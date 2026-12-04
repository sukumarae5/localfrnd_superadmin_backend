const express = require('express');
const controller = require('./rewards.controller');
const { authenticateUser } = require('../../middleware/Userauth.middleware');


const router = express.Router();

router.post('/daily', authenticateUser, controller.claimDaily);

module.exports = router;