const pool = require('../config/database');
const logger = require('../config/logger');
const slotService = require('./slotService');

class BookingService {
    /**
     * Create a new booking with transaction and locking to prevent overbooking
     * @param {Object} bookingData - Booking data
     * @returns {Promise<Object>} Created booking
     */
    async createBooking(bookingData) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const { slotId, userId, date, startTime, endTime } = bookingData;

            // Use FOR UPDATE to lock the slot row and prevent concurrent bookings
            const [slots] = await connection.execute(
                `SELECT id, capacity, available_capacity, date, start_time, end_time
                 FROM slots
                 WHERE id = ?
                 FOR UPDATE`,
                [slotId]
            );

            if (slots.length === 0) {
                await connection.rollback();
                throw new Error('Slot not found');
            }

            const slot = slots[0];

            // Verify slot details match
            if (slot.date.toISOString().split('T')[0] !== date ||
                slot.start_time !== startTime ||
                slot.end_time !== endTime) {
                await connection.rollback();
                throw new Error('Slot details do not match');
            }

            // Prevent booking past slots
            const slotDateTime = new Date(`${date} ${startTime}`);
            const now = new Date();
            if (slotDateTime < now) {
                await connection.rollback();
                throw new Error('Cannot book past slots');
            }

            // Check availability (double-check with lock)
            if (slot.available_capacity <= 0) {
                await connection.rollback();
                throw new Error('Slot is fully booked');
            }

            // Check for existing pending/confirmed booking by same user for same slot
            const [existingBookings] = await connection.execute(
                `SELECT id FROM bookings
                 WHERE slot_id = ? AND user_id = ? 
                 AND status IN ('pending', 'confirmed')`,
                [slotId, userId]
            );

            if (existingBookings.length > 0) {
                await connection.rollback();
                throw new Error('You already have a booking for this slot');
            }

            // Calculate expiry time (default 15 minutes)
            const expiryMinutes = parseInt(process.env.BOOKING_EXPIRY_MINUTES) || 15;
            const expiresAt = new Date();
            expiresAt.setMinutes(expiresAt.getMinutes() + expiryMinutes);

            // Create booking
            const [bookingResult] = await connection.execute(
                `INSERT INTO bookings (slot_id, user_id, status, expires_at)
                 VALUES (?, ?, 'pending', ?)`,
                [slotId, userId, expiresAt]
            );

            // Decrease available capacity
            await connection.execute(
                `UPDATE slots 
                 SET available_capacity = available_capacity - 1
                 WHERE id = ?`,
                [slotId]
            );

            // Log booking history
            await connection.execute(
                `INSERT INTO booking_history (booking_id, old_status, new_status, notes)
                 VALUES (?, NULL, 'pending', 'Booking created')`,
                [bookingResult.insertId]
            );

            await connection.commit();

            const booking = {
                id: bookingResult.insertId,
                slotId,
                userId,
                status: 'pending',
                expiresAt,
                createdAt: new Date()
            };

            logger.info(`Booking created: ID ${booking.id}, Slot ID ${slotId}, User ID ${userId}`);

            return booking;
        } catch (error) {
            await connection.rollback();
            logger.error('Error creating booking:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Confirm a booking
     * @param {number} bookingId - Booking ID
     * @param {number} userId - User ID (for authorization)
     * @returns {Promise<Object>} Updated booking
     */
    async confirmBooking(bookingId, userId) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [bookings] = await connection.execute(
                `SELECT * FROM bookings WHERE id = ? FOR UPDATE`,
                [bookingId]
            );

            if (bookings.length === 0) {
                await connection.rollback();
                throw new Error('Booking not found');
            }

            const booking = bookings[0];

            // Authorization check
            if (booking.user_id !== userId) {
                await connection.rollback();
                throw new Error('Unauthorized to confirm this booking');
            }

            // Check if booking is in valid state
            if (booking.status === 'cancelled') {
                await connection.rollback();
                throw new Error('Cannot confirm a cancelled booking');
            }

            if (booking.status === 'expired') {
                await connection.rollback();
                throw new Error('Cannot confirm an expired booking');
            }

            if (booking.status === 'confirmed') {
                await connection.rollback();
                return booking; // Already confirmed
            }

            // Check if booking has expired
            if (booking.expires_at && new Date(booking.expires_at) < new Date()) {
                await connection.rollback();
                throw new Error('Booking has expired');
            }

            const oldStatus = booking.status;

            // Update booking status
            await connection.execute(
                `UPDATE bookings 
                 SET status = 'confirmed', expires_at = NULL
                 WHERE id = ?`,
                [bookingId]
            );

            // Log status change
            await connection.execute(
                `INSERT INTO booking_history (booking_id, old_status, new_status, notes)
                 VALUES (?, ?, 'confirmed', 'Booking confirmed')`,
                [bookingId, oldStatus]
            );

            await connection.commit();

            logger.info(`Booking confirmed: ID ${bookingId}`);

            const [updated] = await connection.execute(
                `SELECT * FROM bookings WHERE id = ?`,
                [bookingId]
            );

            return updated[0];
        } catch (error) {
            await connection.rollback();
            logger.error('Error confirming booking:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Cancel a booking and release the slot
     * @param {number} bookingId - Booking ID
     * @param {number} userId - User ID (for authorization)
     * @returns {Promise<Object>} Updated booking
     */
    async cancelBooking(bookingId, userId) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [bookings] = await connection.execute(
                `SELECT * FROM bookings WHERE id = ? FOR UPDATE`,
                [bookingId]
            );

            if (bookings.length === 0) {
                await connection.rollback();
                throw new Error('Booking not found');
            }

            const booking = bookings[0];

            // Authorization check
            if (booking.user_id !== userId) {
                await connection.rollback();
                throw new Error('Unauthorized to cancel this booking');
            }

            // Check if already cancelled
            if (booking.status === 'cancelled') {
                await connection.rollback();
                return booking; // Already cancelled
            }

            const oldStatus = booking.status;

            // Update booking status
            await connection.execute(
                `UPDATE bookings 
                 SET status = 'cancelled', cancelled_at = NOW()
                 WHERE id = ?`,
                [bookingId]
            );

            // Release slot capacity (only if booking was confirmed or pending)
            if (oldStatus === 'confirmed' || oldStatus === 'pending') {
                await connection.execute(
                    `UPDATE slots 
                     SET available_capacity = available_capacity + 1
                     WHERE id = ?`,
                    [booking.slot_id]
                );
            }

            // Log status change
            await connection.execute(
                `INSERT INTO booking_history (booking_id, old_status, new_status, notes)
                 VALUES (?, ?, 'cancelled', 'Booking cancelled')`,
                [bookingId, oldStatus]
            );

            await connection.commit();

            logger.info(`Booking cancelled: ID ${bookingId}, Slot capacity released`);

            const [updated] = await connection.execute(
                `SELECT * FROM bookings WHERE id = ?`,
                [bookingId]
            );

            return updated[0];
        } catch (error) {
            await connection.rollback();
            logger.error('Error cancelling booking:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Expire pending bookings that have passed their expiry time
     * @returns {Promise<number>} Number of expired bookings
     */
    async expirePendingBookings() {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            // Find expired pending bookings
            const [expiredBookings] = await connection.execute(
                `SELECT id, slot_id FROM bookings
                 WHERE status = 'pending'
                 AND expires_at < NOW()
                 FOR UPDATE`
            );

            if (expiredBookings.length === 0) {
                await connection.commit();
                return 0;
            }

            const bookingIds = expiredBookings.map(b => b.id);
            const slotIds = [...new Set(expiredBookings.map(b => b.slot_id))];

            // Update bookings to expired
            await connection.execute(
                `UPDATE bookings 
                 SET status = 'expired'
                 WHERE id IN (${bookingIds.map(() => '?').join(',')})`,
                bookingIds
            );

            // Release slot capacities
            for (const slotId of slotIds) {
                const count = expiredBookings.filter(b => b.slot_id === slotId).length;
                await connection.execute(
                    `UPDATE slots 
                     SET available_capacity = available_capacity + ?
                     WHERE id = ?`,
                    [count, slotId]
                );
            }

            // Log status changes
            for (const booking of expiredBookings) {
                await connection.execute(
                    `INSERT INTO booking_history (booking_id, old_status, new_status, notes)
                     VALUES (?, 'pending', 'expired', 'Booking expired automatically')`,
                    [booking.id]
                );
            }

            await connection.commit();

            logger.info(`Expired ${expiredBookings.length} pending bookings`);

            return expiredBookings.length;
        } catch (error) {
            await connection.rollback();
            logger.error('Error expiring bookings:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Reschedule a booking to a new slot
     * @param {number} bookingId - Booking ID
     * @param {number} newSlotId - New slot ID
     * @param {number} userId - User ID (for authorization)
     * @returns {Promise<Object>} Updated booking
     */
    async rescheduleBooking(bookingId, newSlotId, userId) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            // Get current booking
            const [bookings] = await connection.execute(
                `SELECT * FROM bookings WHERE id = ? FOR UPDATE`,
                [bookingId]
            );

            if (bookings.length === 0) {
                await connection.rollback();
                throw new Error('Booking not found');
            }

            const booking = bookings[0];

            // Authorization check
            if (booking.user_id !== userId) {
                await connection.rollback();
                throw new Error('Unauthorized to reschedule this booking');
            }

            // Check if booking can be rescheduled
            if (booking.status === 'cancelled') {
                await connection.rollback();
                throw new Error('Cannot reschedule a cancelled booking');
            }

            if (booking.status === 'expired') {
                await connection.rollback();
                throw new Error('Cannot reschedule an expired booking');
            }

            // Check new slot availability
            const [newSlots] = await connection.execute(
                `SELECT id, available_capacity FROM slots WHERE id = ? FOR UPDATE`,
                [newSlotId]
            );

            if (newSlots.length === 0) {
                await connection.rollback();
                throw new Error('New slot not found');
            }

            const newSlot = newSlots[0];

            if (newSlot.available_capacity <= 0) {
                await connection.rollback();
                throw new Error('New slot is fully booked');
            }

            // Release old slot capacity
            if (booking.status === 'confirmed' || booking.status === 'pending') {
                await connection.execute(
                    `UPDATE slots 
                     SET available_capacity = available_capacity + 1
                     WHERE id = ?`,
                    [booking.slot_id]
                );
            }

            // Reserve new slot capacity
            await connection.execute(
                `UPDATE slots 
                 SET available_capacity = available_capacity - 1
                 WHERE id = ?`,
                [newSlotId]
            );

            // Update booking
            const expiryMinutes = parseInt(process.env.BOOKING_EXPIRY_MINUTES) || 15;
            const expiresAt = new Date();
            expiresAt.setMinutes(expiresAt.getMinutes() + expiryMinutes);

            await connection.execute(
                `UPDATE bookings 
                 SET slot_id = ?, status = 'pending', expires_at = ?
                 WHERE id = ?`,
                [newSlotId, expiresAt, bookingId]
            );

            // Log reschedule
            await connection.execute(
                `INSERT INTO booking_history (booking_id, old_status, new_status, notes)
                 VALUES (?, ?, 'pending', 'Booking rescheduled to new slot')`,
                [bookingId, booking.status]
            );

            await connection.commit();

            logger.info(`Booking rescheduled: ID ${bookingId}, Old Slot: ${booking.slot_id}, New Slot: ${newSlotId}`);

            const [updated] = await connection.execute(
                `SELECT * FROM bookings WHERE id = ?`,
                [bookingId]
            );

            return updated[0];
        } catch (error) {
            await connection.rollback();
            logger.error('Error rescheduling booking:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Get booking by ID
     * @param {number} bookingId - Booking ID
     * @returns {Promise<Object|null>} Booking object or null
     */
    async getBookingById(bookingId) {
        try {
            const [rows] = await pool.execute(
                `SELECT b.*, s.date, s.start_time, s.end_time
                 FROM bookings b
                 JOIN slots s ON b.slot_id = s.id
                 WHERE b.id = ?`,
                [bookingId]
            );

            return rows.length > 0 ? rows[0] : null;
        } catch (error) {
            logger.error('Error getting booking by ID:', error);
            throw error;
        }
    }

    /**
     * Get bookings by user ID
     * @param {number} userId - User ID
     * @returns {Promise<Array>} Array of bookings
     */
    async getBookingsByUserId(userId) {
        try {
            const [rows] = await pool.execute(
                `SELECT b.*, s.date, s.start_time, s.end_time
                 FROM bookings b
                 JOIN slots s ON b.slot_id = s.id
                 WHERE b.user_id = ?
                 ORDER BY b.created_at DESC`,
                [userId]
            );

            return rows;
        } catch (error) {
            logger.error('Error getting bookings by user ID:', error);
            throw error;
        }
    }

    /**
     * Get bookings by slot ID
     * @param {number} slotId - Slot ID
     * @returns {Promise<Array>} Array of bookings
     */
    async getBookingsBySlotId(slotId) {
        try {
            const [rows] = await pool.execute(
                `SELECT * FROM bookings WHERE slot_id = ? ORDER BY created_at DESC`,
                [slotId]
            );

            return rows;
        } catch (error) {
            logger.error('Error getting bookings by slot ID:', error);
            throw error;
        }
    }
}

module.exports = new BookingService();
