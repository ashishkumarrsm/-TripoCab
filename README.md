# Slot Booking System

A robust slot booking system built with Node.js and MySQL that handles concurrent bookings, prevents overbooking, and manages booking lifecycle (pending, confirmed, cancelled, expired).

## Features

✅ **Slot Availability Checking** - Check available slots for a specific date  
✅ **Double Booking Prevention** - Uses database transactions and row-level locking (FOR UPDATE)  
✅ **Concurrent Booking Handling** - Handles multiple users booking simultaneously  
✅ **Slot Capacity Management** - Increase/decrease slot capacity with validation  
✅ **Booking Status Management** - Support for pending, confirmed, cancelled, and expired statuses  
✅ **Slot Lock & Release** - Automatic slot release on booking failure or cancellation  
✅ **Cancel & Reschedule** - Full support for cancelling and rescheduling bookings  
✅ **Past Slot Restriction** - Prevents booking slots in the past  
✅ **Error Handling & Logging** - Comprehensive error handling with Winston logger  
✅ **Automatic Expiry** - Pending bookings automatically expire after configured time (default: 15 minutes)

## Tech Stack

- **Node.js** - Runtime environment
- **Express.js** - Web framework
- **MySQL** - Database with InnoDB engine for transactions
- **Winston** - Logging library
- **dotenv** - Environment configuration

## Prerequisites

- Node.js (v14 or higher)
- MySQL (v5.7 or higher)
- npm or yarn

## Installation

1. **Clone the repository** (or navigate to the project directory)

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   
   Edit `.env` and update the database credentials:
   ```env
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=your_password
   DB_NAME=slot_booking_db
   DB_PORT=3306
   PORT=3000
   BOOKING_EXPIRY_MINUTES=15
   ```

4. **Initialize the database:**
   ```bash
   npm run init-db
   ```
   
   Or manually run the SQL schema:
   ```bash
   mysql -u root -p < database/schema.sql
   ```

## Running the Application

**Development mode:**
```bash
npm run dev
```

**Production mode:**
```bash
npm start
```

The server will start on `http://localhost:3000` (or the port specified in `.env`).

## API Endpoints

### Slots

#### Get Available Slots
```http
GET /api/slots/available?date=2024-01-15
```

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "date": "2024-01-15",
      "start_time": "09:00:00",
      "end_time": "10:00:00",
      "capacity": 5,
      "available_capacity": 3
    }
  ],
  "count": 1
}
```

#### Get Slot by ID
```http
GET /api/slots/:id
```

#### Create Slot
```http
POST /api/slots
Content-Type: application/json

{
  "date": "2024-01-15",
  "startTime": "09:00:00",
  "endTime": "10:00:00",
  "capacity": 5
}
```

#### Increase Slot Capacity
```http
PATCH /api/slots/:id/increase-capacity
Content-Type: application/json

{
  "increment": 2
}
```

#### Decrease Slot Capacity
```http
PATCH /api/slots/:id/decrease-capacity
Content-Type: application/json

{
  "decrement": 1
}
```

### Bookings

#### Create Booking
```http
POST /api/bookings
Content-Type: application/json

{
  "slotId": 1,
  "userId": 123,
  "date": "2024-01-15",
  "startTime": "09:00:00",
  "endTime": "10:00:00"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Booking created successfully",
  "data": {
    "id": 1,
    "slotId": 1,
    "userId": 123,
    "status": "pending",
    "expiresAt": "2024-01-15T09:15:00.000Z",
    "createdAt": "2024-01-15T09:00:00.000Z"
  }
}
```

#### Get Booking by ID
```http
GET /api/bookings/:id
```

#### Get User Bookings
```http
GET /api/bookings/user/:userId
```

#### Confirm Booking
```http
PATCH /api/bookings/:id/confirm
Content-Type: application/json

{
  "userId": 123
}
```

#### Cancel Booking
```http
PATCH /api/bookings/:id/cancel
Content-Type: application/json

{
  "userId": 123
}
```

#### Reschedule Booking
```http
PATCH /api/bookings/:id/reschedule
Content-Type: application/json

{
  "userId": 123,
  "newSlotId": 2
}
```

## Key Implementation Details

### Preventing Overbooking

1. **Row-Level Locking**: Uses `SELECT ... FOR UPDATE` to lock slot rows during booking
2. **Transactions**: All booking operations are wrapped in database transactions
3. **Atomic Updates**: Slot capacity is decremented atomically within the same transaction
4. **Double-Check Pattern**: Availability is checked both before and after acquiring the lock

### Concurrency Handling

- Database transactions ensure atomicity
- `FOR UPDATE` locks prevent race conditions
- Connection pooling manages concurrent database connections
- Automatic retry logic can be added at the application level if needed

### Booking Lifecycle

1. **Pending**: Initial state, expires after configured time (default: 15 minutes)
2. **Confirmed**: User confirms the booking, expiry removed
3. **Cancelled**: User cancels, slot capacity is released
4. **Expired**: Pending booking expired, slot capacity automatically released

### Automatic Expiry

A background task runs every minute to expire pending bookings that have passed their expiry time. This ensures slots are released if users don't confirm their bookings.

## Database Schema

### Tables

- **slots**: Stores available time slots with capacity information
- **bookings**: Stores booking records with status tracking
- **booking_history**: Audit trail for booking status changes

### Key Constraints

- Unique constraint on `(date, start_time, end_time)` for slots
- Foreign key constraints maintain referential integrity
- Indexes on frequently queried columns for performance

## Error Handling

All endpoints return consistent error responses:

```json
{
  "success": false,
  "message": "Error description",
  "error": "Detailed error message"
}
```

Common error scenarios:
- Slot not found
- Slot fully booked
- Past slot booking attempt
- Invalid booking state transitions
- Unauthorized operations

## Logging

Logs are written to:
- Console (with colors in development)
- `logs/combined.log` - All logs
- `logs/error.log` - Error logs only

Log levels: `error`, `warn`, `info`, `debug`

## Testing Scenarios

### Test Concurrent Bookings

You can test concurrent bookings using multiple requests:

```bash
# Terminal 1
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -d '{"slotId":1,"userId":1,"date":"2024-01-15","startTime":"09:00:00","endTime":"10:00:00"}'

# Terminal 2 (simultaneously)
curl -X POST http://localhost:3000/api/bookings \
  -H "Content-Type: application/json" \
  -d '{"slotId":1,"userId":2,"date":"2024-01-15","startTime":"09:00:00","endTime":"10:00:00"}'
```

Only one booking should succeed if capacity is 1.

### Test Booking Expiry

1. Create a booking (status: pending)
2. Wait for expiry time (default: 15 minutes)
3. Check that booking status changed to "expired"
4. Verify slot capacity was released

## Project Structure

```
.
├── config/
│   ├── database.js      # Database connection pool
│   └── logger.js        # Winston logger configuration
├── database/
│   └── schema.sql       # Database schema
├── routes/
│   ├── slotRoutes.js    # Slot endpoints
│   └── bookingRoutes.js # Booking endpoints
├── services/
│   ├── slotService.js   # Slot business logic
│   └── bookingService.js # Booking business logic
├── scripts/
│   └── initDatabase.js  # Database initialization script
├── logs/                # Log files (auto-created)
├── server.js            # Express app entry point
├── package.json
└── README.md
```

## Future Enhancements

- Add authentication/authorization middleware
- Implement rate limiting
- Add comprehensive test suite
- Add API documentation with Swagger
- Implement booking reminders
- Add email notifications
- Support for recurring slots
- Add admin dashboard

## License

ISC
