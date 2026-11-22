const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { hasEligibleBooking, maskContactDetails } = require('../utils/masking');
const { createNotification } = require('../services/notificationService');

// All chat routes require authentication
router.use(requireAuth);

let ioRef = null;
router.setIO = (io) => {
  ioRef = io;
};

// 1. Get All Conversations for current user
router.get('/conversations', (req, res) => {
  try {
    const isCustomer = req.user.role === 'customer';

    let query = '';
    if (isCustomer) {
      query = `
        SELECT 
          c.id,
          c.booking_id,
          c.updated_at,
          u.id as partner_id,
          u.full_name as partner_name,
          u.profile_photo as partner_photo,
          cg.service_category as partner_category,
          cg.id as caregiver_id,
          (SELECT message_text FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
          (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time,
          (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND sender_id != ? AND is_read = 0) as unread_count
        FROM conversations c
        JOIN users u ON c.caregiver_user_id = u.id
        LEFT JOIN caregivers cg ON u.id = cg.user_id
        WHERE c.customer_id = ?
        ORDER BY c.updated_at DESC
      `;
    } else {
      query = `
        SELECT 
          c.id,
          c.booking_id,
          c.updated_at,
          u.id as partner_id,
          u.full_name as partner_name,
          u.profile_photo as partner_photo,
          'Customer' as partner_category,
          NULL as caregiver_id,
          (SELECT message_text FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
          (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time,
          (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND sender_id != ? AND is_read = 0) as unread_count
        FROM conversations c
        JOIN users u ON c.customer_id = u.id
        WHERE c.caregiver_user_id = ?
        ORDER BY c.updated_at DESC
      `;
    }

    const conversations = db.prepare(query).all(req.user.id, req.user.id);
    return res.json({ success: true, data: conversations });
  } catch (err) {
    console.error('Error fetching conversations:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve conversations.' });
  }
});

// 2. Initiate or Fetch Conversation with a Caregiver
router.post('/initiate', (req, res) => {
  try {
    const { caregiver_id, caregiver_user_id } = req.body;

    let targetCaregiverUserId = caregiver_user_id;
    if (!targetCaregiverUserId && caregiver_id) {
      const cg = db.prepare('SELECT user_id FROM caregivers WHERE id = ?').get(caregiver_id);
      if (cg) targetCaregiverUserId = cg.user_id;
    }

    if (!targetCaregiverUserId) {
      return res.status(400).json({ success: false, message: 'Caregiver identifier is required.' });
    }

    // Role check: customer initiates with caregiver, or caregiver with customer
    let customerId, careUserId;
    if (req.user.role === 'customer') {
      customerId = req.user.id;
      careUserId = targetCaregiverUserId;
    } else {
      customerId = targetCaregiverUserId;
      careUserId = req.user.id;
    }

    let conv = db.prepare(`
      SELECT id FROM conversations WHERE customer_id = ? AND caregiver_user_id = ?
    `).get(customerId, careUserId);

    if (!conv) {
      const result = db.prepare(`
        INSERT INTO conversations (customer_id, caregiver_user_id)
        VALUES (?, ?)
      `).run(customerId, careUserId);
      conv = { id: result.lastInsertRowid };
    }

    return res.json({ success: true, conversationId: conv.id });
  } catch (err) {
    console.error('Error initiating conversation:', err);
    return res.status(500).json({ success: false, message: 'Failed to initiate conversation.' });
  }
});

// 3. Get Messages in a Conversation
router.get('/conversations/:id/messages', (req, res) => {
  try {
    const conversationId = parseInt(req.params.id, 10);
    const conv = db.prepare(`
      SELECT c.*, 
        u_cust.full_name as customer_name, u_cust.profile_photo as customer_photo,
        u_care.full_name as caregiver_name, u_care.profile_photo as caregiver_photo
      FROM conversations c
      JOIN users u_cust ON c.customer_id = u_cust.id
      JOIN users u_care ON c.caregiver_user_id = u_care.id
      WHERE c.id = ?
    `).get(conversationId);

    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    // Participant verification
    if (conv.customer_id !== req.user.id && conv.caregiver_user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Unauthorized access to this conversation.' });
    }

    // Mark partner's messages as read
    db.prepare(`
      UPDATE messages SET is_read = 1 WHERE conversation_id = ? AND sender_id != ?
    `).run(conversationId, req.user.id);

    // Check if eligible booking exists to decide contact masking
    const isBookingConfirmed = hasEligibleBooking(conv.customer_id, conv.caregiver_user_id);

    const messages = db.prepare(`
      SELECT 
        m.id,
        m.conversation_id,
        m.sender_id,
        m.message_text,
        m.is_read,
        m.created_at,
        u.full_name as sender_name,
        u.profile_photo as sender_photo
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE m.conversation_id = ?
      ORDER BY m.created_at ASC
    `).all(conversationId);

    // Apply masking if booking is NOT confirmed yet
    const processedMessages = messages.map((msg) => ({
      ...msg,
      message_text: maskContactDetails(msg.message_text, !isBookingConfirmed)
    }));

    const partner = req.user.id === conv.customer_id
      ? { id: conv.caregiver_user_id, name: conv.caregiver_name, photo: conv.caregiver_photo, role: 'caregiver' }
      : { id: conv.customer_id, name: conv.customer_name, photo: conv.customer_photo, role: 'customer' };

    return res.json({
      success: true,
      data: {
        conversationId,
        partner,
        isBookingConfirmed,
        messages: processedMessages
      }
    });
  } catch (err) {
    console.error('Error fetching messages:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve messages.' });
  }
});

// 4. Send Message in a Conversation
router.post('/conversations/:id/messages', (req, res) => {
  try {
    const conversationId = parseInt(req.params.id, 10);
    const { message_text } = req.body;

    if (!message_text || !message_text.trim()) {
      return res.status(400).json({ success: false, message: 'Message content cannot be empty.' });
    }

    const conv = db.prepare(`
      SELECT customer_id, caregiver_user_id FROM conversations WHERE id = ?
    `).get(conversationId);

    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    if (conv.customer_id !== req.user.id && conv.caregiver_user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Unauthorized to send message in this conversation.' });
    }

    const recipientId = req.user.id === conv.customer_id ? conv.caregiver_user_id : conv.customer_id;

    // Insert message and update conversation
    let messageId;
    db.transaction(() => {
      const mRes = db.prepare(`
        INSERT INTO messages (conversation_id, sender_id, message_text, is_read)
        VALUES (?, ?, ?, 0)
      `).run(conversationId, req.user.id, message_text.trim());
      messageId = mRes.lastInsertRowid;

      db.prepare(`
        UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(conversationId);
    })();

    const isBookingConfirmed = hasEligibleBooking(conv.customer_id, conv.caregiver_user_id);
    const displayMessage = maskContactDetails(message_text.trim(), !isBookingConfirmed);

    const messageData = {
      id: messageId,
      conversation_id: conversationId,
      sender_id: req.user.id,
      sender_name: req.user.full_name,
      sender_photo: req.user.profile_photo,
      message_text: displayMessage,
      is_read: 0,
      created_at: new Date().toISOString()
    };

    // Emit via Socket.IO if connected
    if (ioRef) {
      ioRef.to(`conversation_${conversationId}`).emit('new_message', messageData);
    }

    // Create Notification for recipient
    createNotification({
      userId: recipientId,
      type: 'new_message',
      title: `Message from ${req.user.full_name}`,
      message: displayMessage.length > 60 ? displayMessage.slice(0, 57) + '...' : displayMessage,
      link: req.user.role === 'customer' ? '/caregiver/chats' : '/customer/chats'
    });

    return res.status(201).json({
      success: true,
      message: messageData
    });
  } catch (err) {
    console.error('Error sending message:', err);
    return res.status(500).json({ success: false, message: 'Failed to send message.' });
  }
});

module.exports = router;

