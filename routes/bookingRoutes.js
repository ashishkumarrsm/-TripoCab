const express = require('express');
const router = express.Router();
const bookingService = require('../services/bookingService');
const slotService = require('../services/slotService');
const logger = require('../config/logger');

/**
 * POST /api/bookings
 * Create a new booking
 * Body: { slotId, userId, date, startTime, endTime }
 */
router.post('/', async (req, res) => {
    try {
        const { slotId, userId, date, startTime, endTime } = req.body;

        // Validation
        if (!slotId || !userId || !date || !startTime || !endTime) {
            return res.status(400).json({
                success: false,
                message: 'slotId, userId, date, startTime, and endTime are required'
            });
        }

        // Validate date format
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        if (!dateRegex.test(date)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid date format. Use YYYY-MM-DD'
            });
        }

        // Validate time format
        const timeRegex = /^\d{2}:\d{2}:\d{2}$/;
        if (!timeRegex.test(startTime) || !timeRegex.test(endTime)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid time format. Use HH:mm:ss'
            });
        }

        const booking = await bookingService.createBooking({
            slotId: parseInt(slotId),
            userId: parseInt(userId),
            date,
            startTime,
            endTime
        });

        res.status(201).json({
            success: true,
            message: 'Booking created successfully',
            data: booking
        });
    } catch (error) {
        logger.error('Error in POST /api/bookings:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

/**
 * GET /api/bookings/:id
 * Get booking by ID
 */
router.get('/:id', async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);

        if (isNaN(bookingId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid booking ID'
            });
        }

        const booking = await bookingService.getBookingById(bookingId);

        if (!booking) {
            return res.status(404).json({
                success: false,
                message: 'Booking not found'
            });
        }

        res.json({
            success: true,
            data: booking
        });
    } catch (error) {
        logger.error('Error in GET /api/bookings/:id:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
});

/**
 * GET /api/bookings/user/:userId
 * Get all bookings for a user
 */
router.get('/user/:userId', async (req, res) => {
    try {
        const userId = parseInt(req.params.userId);

        if (isNaN(userId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid user ID'
            });
        }

        const bookings = await bookingService.getBookingsByUserId(userId);

        res.json({
            success: true,
            data: bookings,
            count: bookings.length
        });
    } catch (error) {
        logger.error('Error in GET /api/bookings/user/:userId:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
});

/**
 * PATCH /api/bookings/:id/confirm
 * Confirm a booking
 * Body: { userId }
 */
router.patch('/:id/confirm', async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);
        const { userId } = req.body;

        if (isNaN(bookingId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid booking ID'
            });
        }

        if (!userId) {
            return res.status(400).json({
                success: false,
                message: 'userId is required'
            });
        }

        const booking = await bookingService.confirmBooking(bookingId, parseInt(userId));

        res.json({
            success: true,
            message: 'Booking confirmed successfully',
            data: booking
        });
    } catch (error) {
        logger.error('Error in PATCH /api/bookings/:id/confirm:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

/**
 * PATCH /api/bookings/:id/cancel
 * Cancel a booking
 * Body: { userId }
 */
router.patch('/:id/cancel', async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);
        const { userId } = req.body;

        if (isNaN(bookingId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid booking ID'
            });
        }

        if (!userId) {
            return res.status(400).json({
                success: false,
                message: 'userId is required'
            });
        }

        const booking = await bookingService.cancelBooking(bookingId, parseInt(userId));

        res.json({
            success: true,
            message: 'Booking cancelled successfully',
            data: booking
        });
    } catch (error) {
        logger.error('Error in PATCH /api/bookings/:id/cancel:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

/**
 * PATCH /api/bookings/:id/reschedule
 * Reschedule a booking to a new slot
 * Body: { userId, newSlotId }
 */
router.patch('/:id/reschedule', async (req, res) => {
    try {
        const bookingId = parseInt(req.params.id);
        const { userId, newSlotId } = req.body;

        if (isNaN(bookingId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid booking ID'
            });
        }

        if (!userId || !newSlotId) {
            return res.status(400).json({
                success: false,
                message: 'userId and newSlotId are required'
            });
        }

        const booking = await bookingService.rescheduleBooking(
            bookingId,
            parseInt(newSlotId),
            parseInt(userId)
        );

        res.json({
            success: true,
            message: 'Booking rescheduled successfully',
            data: booking
        });
    } catch (error) {
        logger.error('Error in PATCH /api/bookings/:id/reschedule:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

module.exports = router;
