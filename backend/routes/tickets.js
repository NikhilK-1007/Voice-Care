/**
 * VoiceCare support tickets
 *
 * POST /api/tickets creates a ticket on the server and pushes it to the owner
 * through the first configured channel. The app never has to open WhatsApp.
 * No visit, patient record or summary is accepted or stored here.
 */

const express = require('express');
const { deliverTicket } = require('../services/ticketDelivery');

const router = express.Router();

const CATEGORIES = ['Bug', 'Question', 'Suggestion'];

function ticketId(now = new Date()) {
  const pad = (value, length = 2) => String(value).padStart(length, '0');
  const day = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  return `VC-${day}-${pad(Math.floor(Math.random() * 10000), 4)}`;
}

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/\u0000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

router.post('/tickets', async (req, res) => {
  const name = cleanText(req.body?.name, 60);
  const category = cleanText(req.body?.category, 20);
  const description = cleanText(req.body?.description, 600);

  const errors = [];
  if (!name) errors.push('name');
  if (!CATEGORIES.includes(category)) errors.push('category');
  if (description.length < 5) errors.push('description');
  if (errors.length) {
    return res.status(400).json({
      success: false,
      error: `Please fill in: ${errors.join(', ')}.`,
      fields: errors,
      retryable: false
    });
  }

  const ticket = {
    id: ticketId(),
    name,
    category,
    description,
    createdAt: new Date().toISOString()
  };

  const result = await deliverTicket(ticket);

  if (!result.delivered) {
    if (result.reason === 'not-configured') {
      return res.status(503).json({
        success: false,
        code: 'TICKET_DELIVERY_NOT_CONFIGURED',
        error: 'Ticket delivery is not set up on the server yet. Your ticket was saved on this phone.',
        ticketId: ticket.id,
        retryable: false
      });
    }
    return res.status(502).json({
      success: false,
      code: 'TICKET_DELIVERY_FAILED',
      error: 'The support message could not be sent. Your ticket was saved on this phone.',
      ticketId: ticket.id,
      retryable: true
    });
  }

  return res.json({
    success: true,
    data: {
      ticketId: ticket.id,
      channel: result.channel,
      createdAt: ticket.createdAt
    }
  });
});

module.exports = router;
module.exports.ticketId = ticketId;
