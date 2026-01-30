const express = require('express');
const router = express.Router();
const slotService = require('../services/slotService');
const logger = require('../config/logger');

/**
 * GET /api/slots/available?date=YYYY-MM-DD
 * Get all available slots for a specific date
 */
router.get('/available', async (req, res) => {
    try {
        const { date } = req.query;

        if (!date) {
            return res.status(400).json({
                success: false,
                message: 'Date parameter is required (format: YYYY-MM-DD)'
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

        const slots = await slotService.getAvailableSlots(date);

        res.json({
            success: true,
            data: slots,
            count: slots.length
        });
    } catch (error) {
        logger.error('Error in GET /api/slots/available:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
});

/**
 * GET /api/slots/:id
 * Get slot by ID
 */
router.get('/:id', async (req, res) => {
    try {
        const slotId = parseInt(req.params.id);

        if (isNaN(slotId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid slot ID'
            });
        }

        const slot = await slotService.getSlotById(slotId);

        if (!slot) {
            return res.status(404).json({
                success: false,
                message: 'Slot not found'
            });
        }

        res.json({
            success: true,
            data: slot
        });
    } catch (error) {
        logger.error('Error in GET /api/slots/:id:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        });
    }
});

/**
 * POST /api/slots
 * Create a new slot
 * Body: { date, startTime, endTime, capacity }
 */
router.post('/', async (req, res) => {
    try {
        const { date, startTime, endTime, capacity } = req.body;

        // Validation
        if (!date || !startTime || !endTime) {
            return res.status(400).json({
                success: false,
                message: 'date, startTime, and endTime are required'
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

        const slot = await slotService.createSlot({
            date,
            startTime,
            endTime,
            capacity: capacity || 1
        });

        res.status(201).json({
            success: true,
            message: 'Slot created successfully',
            data: slot
        });
    } catch (error) {
        logger.error('Error in POST /api/slots:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

/**
 * PATCH /api/slots/:id/increase-capacity
 * Increase slot capacity
 * Body: { increment }
 */
router.patch('/:id/increase-capacity', async (req, res) => {
    try {
        const slotId = parseInt(req.params.id);
        const { increment } = req.body;

        if (isNaN(slotId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid slot ID'
            });
        }

        if (!increment || increment <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Increment must be a positive number'
            });
        }

        const slot = await slotService.increaseCapacity(slotId, increment);

        res.json({
            success: true,
            message: 'Slot capacity increased successfully',
            data: slot
        });
    } catch (error) {
        logger.error('Error in PATCH /api/slots/:id/increase-capacity:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

/**
 * PATCH /api/slots/:id/decrease-capacity
 * Decrease slot capacity
 * Body: { decrement }
 */
router.patch('/:id/decrease-capacity', async (req, res) => {
    try {
        const slotId = parseInt(req.params.id);
        const { decrement } = req.body;

        if (isNaN(slotId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid slot ID'
            });
        }

        if (!decrement || decrement <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Decrement must be a positive number'
            });
        }

        const slot = await slotService.decreaseCapacity(slotId, decrement);

        res.json({
            success: true,
            message: 'Slot capacity decreased successfully',
            data: slot
        });
    } catch (error) {
        logger.error('Error in PATCH /api/slots/:id/decrease-capacity:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Internal server error',
            error: error.message
        });
    }
});

module.exports = router;
