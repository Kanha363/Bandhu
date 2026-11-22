require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const cors = require('cors');
const { Server } = require('socket.io');

// Database initialization
require('./config/db');

// Socket & Notification services
const { initSocket } = require('./services/socketService');
const { setSocketIO } = require('./services/notificationService');

// Routers
const authRoutes = require('./routes/auth');
const caregiversRoutes = require('./routes/caregivers');
const customerRoutes = require('./routes/customer');
const caregiverRoutes = require('./routes/caregiver');
const bookingRoutes = require('./routes/booking');
const chatRoutes = require('./routes/chat');
const paymentRoutes = require('./routes/payment');
const reviewRoutes = require('./routes/review');
const notificationRoutes = require('./routes/notification');
const adminRoutes = require('./routes/admin');
const pageRoutes = require('./routes/pages');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Attach Socket.IO
initSocket(io);
setSocketIO(io);
if (chatRoutes.setIO) {
  chatRoutes.setIO(io);
}

const PORT = process.env.PORT || 3000;

// Security & Parsing
app.use(cors());
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Static Files
app.use(express.static(path.join(__dirname, '../public')));
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/caregivers', caregiversRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/caregiver', caregiverRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);

// View & Page Routes
app.use('/', pageRoutes);

// 404 Handler
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'Resource or API endpoint not found.' });
  }
  res.status(404).sendFile(path.join(__dirname, '../views/public/404.html'));
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Server Internal Error:', err);
  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ success: false, message: err.message || 'Internal Server Error' });
  }
  res.status(500).send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>500 - Server Error | Bandhu Caretaker</title>
      <script src="https://cdn.tailwindcss.com"></script>
    </head>
    <body class="bg-[#FAF9F5] min-h-screen flex items-center justify-center p-6 text-center text-[#26332D]">
      <div class="max-w-md bg-white p-8 rounded-2xl shadow-sm border border-[#E7EAE6]">
        <div class="w-16 h-16 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4 text-2xl font-bold">500</div>
        <h1 class="text-2xl font-bold mb-2">Something went wrong</h1>
        <p class="text-[#737D76] mb-6">Our system encountered an unexpected condition. Please try again or return home.</p>
        <a href="/" class="inline-block px-6 py-2.5 bg-[#287A57] hover:bg-[#1E5E43] text-white font-medium rounded-xl transition">Return Home</a>
      </div>
    </body>
    </html>
  `);
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(`  Bandhu Caretaker - Compassionate Care Platform`);
    console.log(`  Application running at: http://localhost:${PORT}`);
    console.log(`  Default Admin: admin@bandhu.com | Password: Admin@Bandhu2026`);
    console.log(`=======================================================`);
  });
}

module.exports = { app, server };

