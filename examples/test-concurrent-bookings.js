/**
 * Example script to test concurrent bookings
 * This demonstrates how the system handles multiple simultaneous booking requests
 * 
 * Run: node examples/test-concurrent-bookings.js
 */

const axios = require('axios');

const BASE_URL = 'http://localhost:3000/api';

// Test data
const slotId = 1;
const date = '2024-01-20';
const startTime = '10:00:00';
const endTime = '11:00:00';

async function createBooking(userId) {
    try {
        const response = await axios.post(`${BASE_URL}/bookings`, {
            slotId,
            userId,
            date,
            startTime,
            endTime
        });
        console.log(`✅ User ${userId}: Booking created - ID ${response.data.data.id}`);
        return response.data.data;
    } catch (error) {
        console.log(`❌ User ${userId}: ${error.response?.data?.message || error.message}`);
        return null;
    }
}

async function testConcurrentBookings() {
    console.log('Testing concurrent bookings for the same slot...\n');
    console.log(`Slot ID: ${slotId}, Date: ${date}, Time: ${startTime}-${endTime}\n`);

    // Create multiple booking requests simultaneously
    const promises = [];
    for (let i = 1; i <= 5; i++) {
        promises.push(createBooking(i));
    }

    const results = await Promise.all(promises);
    const successful = results.filter(r => r !== null);
    
    console.log(`\n📊 Results:`);
    console.log(`Total requests: 5`);
    console.log(`Successful bookings: ${successful.length}`);
    console.log(`Failed bookings: ${5 - successful.length}`);
    
    if (successful.length > 0) {
        console.log(`\n✅ Successful booking IDs: ${successful.map(b => b.id).join(', ')}`);
    }
}

// Run the test
testConcurrentBookings().catch(console.error);
