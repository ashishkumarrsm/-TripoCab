# Slot Booking System - Architecture Overview

## 🏗️ System Flow

```
Client Request → Express Server → Routes → Services → Database
                                      ↓
                                   Logger
```

## 📁 File Structure & Responsibilities

### **1. Entry Point**
**`server.js`**
- **Purpose**: Main application entry point
- **Functionality**:
  - Initializes Express server
  - Sets up middleware (JSON parsing, logging)
  - Registers API routes (`/api/slots`, `/api/bookings`)
  - Runs background task (expires pending bookings every 60 seconds)
  - Handles errors and 404 responses
- **Data Flow**: Receives HTTP requests → Routes to appropriate handlers

---

### **2. Configuration Files**

#### **`config/database.js`**
- **Purpose**: Database connection management
- **Functionality**:
  - Creates MySQL connection pool (manages multiple DB connections)
  - Handles connection pooling for better performance
  - Exports pool object for use in services
- **Data**: Connection configuration from `.env` file

#### **`config/logger.js`**
- **Purpose**: Logging system setup
- **Functionality**:
  - Configures Winston logger
  - Logs to console (development) and files (`logs/combined.log`, `logs/error.log`)
  - Formats log messages with timestamps
- **Data**: Logs all operations, errors, and requests

---

### **3. Routes (API Endpoints)**

#### **`routes/slotRoutes.js`**
- **Purpose**: Handles all slot-related HTTP requests
- **Endpoints**:
  - `GET /api/slots/available?date=YYYY-MM-DD` → Get available slots
  - `GET /api/slots/:id` → Get slot by ID
  - `POST /api/slots` → Create new slot
  - `PATCH /api/slots/:id/increase-capacity` → Increase slot capacity
  - `PATCH /api/slots/:id/decrease-capacity` → Decrease slot capacity
- **Data Flow**: 
  - Receives HTTP request → Validates input → Calls `slotService` → Returns JSON response

#### **`routes/bookingRoutes.js`**
- **Purpose**: Handles all booking-related HTTP requests
- **Endpoints**:
  - `POST /api/bookings` → Create booking
  - `GET /api/bookings/:id` → Get booking by ID
  - `GET /api/bookings/user/:userId` → Get user's bookings
  - `PATCH /api/bookings/:id/confirm` → Confirm booking
  - `PATCH /api/bookings/:id/cancel` → Cancel booking
  - `PATCH /api/bookings/:id/reschedule` → Reschedule booking
- **Data Flow**: 
  - Receives HTTP request → Validates input → Calls `bookingService` → Returns JSON response

---

### **4. Services (Business Logic)**

#### **`services/slotService.js`**
- **Purpose**: Slot management business logic
- **Key Functions**:
  - `checkSlotAvailability()` - Checks if slot exists and has capacity
  - `getAvailableSlots()` - Gets all available slots for a date
  - `createSlot()` - Creates new slot with date, time, capacity
  - `increaseCapacity()` - Increases slot capacity (adds to both total and available)
  - `decreaseCapacity()` - Decreases capacity (validates no overbooking)
  - `getSlotById()` - Retrieves slot information
- **Data**: Works with `slots` table
- **Key Feature**: Uses `FOR UPDATE` lock to prevent concurrent modifications

#### **`services/bookingService.js`**
- **Purpose**: Booking management business logic (CORE LOGIC)
- **Key Functions**:
  - `createBooking()` - **Most Important**: Creates booking with transaction + locking
    - Uses `FOR UPDATE` to lock slot row
    - Checks availability within transaction
    - Prevents past slot bookings
    - Prevents double booking by same user
    - Decreases available capacity atomically
    - Creates booking with "pending" status
  - `confirmBooking()` - Changes status from "pending" to "confirmed"
  - `cancelBooking()` - Cancels booking and releases slot capacity
  - `rescheduleBooking()` - Moves booking to new slot (releases old, reserves new)
  - `expirePendingBookings()` - Background task: expires old pending bookings
  - `getBookingById()` - Retrieves booking information
  - `getBookingsByUserId()` - Gets all bookings for a user
- **Data**: Works with `bookings`, `slots`, and `booking_history` tables
- **Key Feature**: All operations use **database transactions** for data consistency

---

### **5. Database**

#### **`database/schema.sql`**
- **Purpose**: Database structure definition
- **Tables**:
  1. **`slots`** - Stores time slots
     - `id`, `date`, `start_time`, `end_time`
     - `capacity` (total seats), `available_capacity` (remaining seats)
   
  2. **`bookings`** - Stores booking records
     - `id`, `slot_id`, `user_id`
     - `status` (pending/confirmed/cancelled/expired)
     - `expires_at` (for pending bookings)
   
  3. **`booking_history`** - Audit trail
     - Tracks all status changes
     - `old_status`, `new_status`, `notes`

---

## 🔄 How Booking Works (Step by Step)

### **Creating a Booking:**

1. **Client sends request** → `POST /api/bookings`
   ```json
   {
     "slotId": 1,
     "userId": 123,
     "date": "2024-01-15",
     "startTime": "09:00:00",
     "endTime": "10:00:00"
   }
   ```

2. **Route receives** → `routes/bookingRoutes.js`
   - Validates input format
   - Calls `bookingService.createBooking()`

3. **Service processes** → `services/bookingService.js`
   - **Starts database transaction**
   - **Locks slot row** with `SELECT ... FOR UPDATE`
   - **Checks**:
     - Slot exists? ✓
     - Slot details match? ✓
     - Not a past slot? ✓
     - Has available capacity? ✓
     - User doesn't already have booking? ✓
   - **If all checks pass**:
     - Creates booking record (status: "pending")
     - Decreases `available_capacity` by 1
     - Logs to `booking_history`
     - **Commits transaction**
   - **If any check fails**:
     - **Rolls back transaction** (nothing saved)
     - Returns error

4. **Response sent** → JSON with booking details or error

### **Preventing Overbooking:**

The key is **`FOR UPDATE`** + **Transaction**:
- `FOR UPDATE` locks the slot row so no other request can read/modify it
- Transaction ensures all operations (check + create + update) happen atomically
- If two users try to book the same slot simultaneously:
  - First request locks the row
  - Second request waits for lock
  - First request completes and commits
  - Second request gets the lock, sees capacity is 0, fails

---

## 🔐 Concurrency Handling

**Problem**: Multiple users booking same slot at same time

**Solution**:
1. **Row-level locking** (`FOR UPDATE`) - Only one transaction can modify a slot at a time
2. **Transactions** - All operations are atomic (all succeed or all fail)
3. **Connection pooling** - Handles multiple concurrent database connections

**Example Flow**:
```
User A Request → Lock Slot 1 → Check Capacity (5 available) → Create Booking → Decrease to 4 → Commit
User B Request → Wait for Lock → Get Lock → Check Capacity (4 available) → Create Booking → Decrease to 3 → Commit
```

---

## ⏰ Automatic Expiry System

**Location**: `server.js` (lines 75-84)

**How it works**:
- Runs every 60 seconds (1 minute)
- Calls `bookingService.expirePendingBookings()`
- Finds all pending bookings where `expires_at < NOW()`
- Changes status to "expired"
- Releases slot capacity back
- Logs to `booking_history`

---

## 📊 Data Flow Summary

### **Slot Operations:**
```
HTTP Request → slotRoutes → slotService → Database (slots table) → Response
```

### **Booking Operations:**
```
HTTP Request → bookingRoutes → bookingService → Database Transaction → 
  ├─ Lock slot (FOR UPDATE)
  ├─ Check availability
  ├─ Create booking
  ├─ Update slot capacity
  └─ Log history
→ Commit/Rollback → Response
```

---

## 🎯 Key Design Patterns

1. **Service Layer Pattern**: Business logic separated from routes
2. **Transaction Pattern**: All critical operations use DB transactions
3. **Locking Pattern**: `FOR UPDATE` prevents race conditions
4. **Connection Pooling**: Efficient database connection management
5. **Logging Pattern**: All operations logged for debugging/auditing

---

## 🔍 Quick Reference: What Each File Does

| File | What It Does |
|------|-------------|
| `server.js` | Starts server, sets up routes, runs background tasks |
| `config/database.js` | Manages MySQL connections |
| `config/logger.js` | Handles all logging |
| `routes/slotRoutes.js` | Slot API endpoints (GET, POST, PATCH) |
| `routes/bookingRoutes.js` | Booking API endpoints (GET, POST, PATCH) |
| `services/slotService.js` | Slot business logic (create, check, capacity management) |
| `services/bookingService.js` | Booking business logic (create, confirm, cancel, reschedule) |
| `database/schema.sql` | Database table definitions |

---

## 💡 Important Concepts

1. **Transaction**: A group of database operations that must all succeed or all fail
2. **FOR UPDATE**: SQL lock that prevents other transactions from modifying a row
3. **Connection Pool**: Reuses database connections instead of creating new ones
4. **Atomic Operation**: An operation that cannot be partially completed
5. **Row-level Locking**: Locking a specific database row to prevent concurrent modifications
