const pool = require('../config/database');
const logger = require('../config/logger');

class SlotService {
    /**
     * Check if a slot is available for booking
     * @param {Date} date - Booking date
     * @param {string} startTime - Start time (HH:mm:ss)
     * @param {string} endTime - End time (HH:mm:ss)
     * @returns {Promise<Object|null>} Slot object if available, null otherwise
     */
    async checkSlotAvailability(date, startTime, endTime) {
        try {
            // Prevent booking past slots
            const slotDateTime = new Date(`${date} ${startTime}`);
            const now = new Date();
            
            if (slotDateTime < now) {
                logger.warn(`Attempt to book past slot: ${date} ${startTime}`);
                return null;
            }

            const [rows] = await pool.execute(
                `SELECT id, capacity, available_capacity, date, start_time, end_time
                 FROM slots
                 WHERE date = ? AND start_time = ? AND end_time = ?
                 AND available_capacity > 0
                 FOR UPDATE`,
                [date, startTime, endTime]
            );

            return rows.length > 0 ? rows[0] : null;
        } catch (error) {
            logger.error('Error checking slot availability:', error);
            throw error;
        }
    }

    /**
     * Get all available slots for a date
     * @param {Date} date - Date to check
     * @returns {Promise<Array>} Array of available slots
     */
    async getAvailableSlots(date) {
        try {
            const [rows] = await pool.execute(
                `SELECT id, date, start_time, end_time, capacity, available_capacity
                 FROM slots
                 WHERE date = ? AND available_capacity > 0
                 AND CONCAT(date, ' ', start_time) > NOW()
                 ORDER BY start_time`,
                [date]
            );

            return rows;
        } catch (error) {
            logger.error('Error getting available slots:', error);
            throw error;
        }
    }

    /**
     * Create a new slot
     * @param {Object} slotData - Slot data
     * @returns {Promise<Object>} Created slot
     */
    async createSlot(slotData) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const { date, startTime, endTime, capacity = 1 } = slotData;

            // Check if slot already exists
            const [existing] = await connection.execute(
                `SELECT id FROM slots WHERE date = ? AND start_time = ? AND end_time = ?`,
                [date, startTime, endTime]
            );

            if (existing.length > 0) {
                throw new Error('Slot already exists for this date and time');
            }

            const [result] = await connection.execute(
                `INSERT INTO slots (date, start_time, end_time, capacity, available_capacity)
                 VALUES (?, ?, ?, ?, ?)`,
                [date, startTime, endTime, capacity, capacity]
            );

            await connection.commit();

            logger.info(`Slot created: ID ${result.insertId}, ${date} ${startTime}-${endTime}`);

            return {
                id: result.insertId,
                date,
                startTime,
                endTime,
                capacity,
                availableCapacity: capacity
            };
        } catch (error) {
            await connection.rollback();
            logger.error('Error creating slot:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Increase slot capacity
     * @param {number} slotId - Slot ID
     * @param {number} increment - Amount to increase
     * @returns {Promise<Object>} Updated slot
     */
    async increaseCapacity(slotId, increment) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const [result] = await connection.execute(
                `UPDATE slots 
                 SET capacity = capacity + ?, 
                     available_capacity = available_capacity + ?
                 WHERE id = ?`,
                [increment, increment, slotId]
            );

            if (result.affectedRows === 0) {
                throw new Error('Slot not found');
            }

            const [updated] = await connection.execute(
                `SELECT * FROM slots WHERE id = ?`,
                [slotId]
            );

            await connection.commit();

            logger.info(`Slot capacity increased: Slot ID ${slotId}, increment: ${increment}`);

            return updated[0];
        } catch (error) {
            await connection.rollback();
            logger.error('Error increasing slot capacity:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Decrease slot capacity (only if no bookings would be affected)
     * @param {number} slotId - Slot ID
     * @param {number} decrement - Amount to decrease
     * @returns {Promise<Object>} Updated slot
     */
    async decreaseCapacity(slotId, decrement) {
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            // Get current slot info
            const [slots] = await connection.execute(
                `SELECT capacity, available_capacity FROM slots WHERE id = ? FOR UPDATE`,
                [slotId]
            );

            if (slots.length === 0) {
                throw new Error('Slot not found');
            }

            const { capacity, available_capacity } = slots[0];
            const newCapacity = capacity - decrement;
            const newAvailableCapacity = available_capacity - decrement;

            // Ensure we don't go below booked capacity
            if (newAvailableCapacity < 0) {
                throw new Error(`Cannot decrease capacity. Current bookings exceed new capacity. Available: ${available_capacity}, Decrement: ${decrement}`);
            }

            if (newCapacity < 0) {
                throw new Error('Capacity cannot be negative');
            }

            const [result] = await connection.execute(
                `UPDATE slots 
                 SET capacity = ?, 
                     available_capacity = ?
                 WHERE id = ?`,
                [newCapacity, newAvailableCapacity, slotId]
            );

            const [updated] = await connection.execute(
                `SELECT * FROM slots WHERE id = ?`,
                [slotId]
            );

            await connection.commit();

            logger.info(`Slot capacity decreased: Slot ID ${slotId}, decrement: ${decrement}`);

            return updated[0];
        } catch (error) {
            await connection.rollback();
            logger.error('Error decreasing slot capacity:', error);
            throw error;
        } finally {
            connection.release();
        }
    }

    /**
     * Get slot by ID
     * @param {number} slotId - Slot ID
     * @returns {Promise<Object|null>} Slot object or null
     */
    async getSlotById(slotId) {
        try {
            const [rows] = await pool.execute(
                `SELECT * FROM slots WHERE id = ?`,
                [slotId]
            );

            return rows.length > 0 ? rows[0] : null;
        } catch (error) {
            logger.error('Error getting slot by ID:', error);
            throw error;
        }
    }
}

module.exports = new SlotService();
