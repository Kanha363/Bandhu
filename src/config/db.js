const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// Ensure data directory exists
const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'bandhu.db');
const db = new Database(dbPath);

// Enable performance optimizations and foreign keys
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initDatabase() {
  // 1. Users Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL COLLATE NOCASE,
      mobile_number TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('customer', 'caregiver', 'admin')),
      profile_photo TEXT DEFAULT NULL,
      account_status TEXT NOT NULL DEFAULT 'active' CHECK(account_status IN ('active', 'inactive', 'suspended')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
    CREATE INDEX IF NOT EXISTS idx_users_status ON users(account_status);
    CREATE INDEX IF NOT EXISTS idx_users_mobile ON users(mobile_number);
  `);

  // 2. Customer Profiles Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS customer_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      address TEXT,
      city TEXT,
      state TEXT,
      emergency_contact TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_customer_profiles_user ON customer_profiles(user_id);
  `);

  // 3. Caregivers Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS caregivers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      service_category TEXT NOT NULL CHECK(service_category IN ('Elder Care', 'Child Care', 'Patient Care')),
      bio TEXT,
      experience_years INTEGER NOT NULL DEFAULT 0,
      qualification TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      hourly_rate REAL NOT NULL DEFAULT 350.00,
      daily_rate REAL NOT NULL DEFAULT 2500.00,
      availability_status TEXT NOT NULL DEFAULT 'available' CHECK(availability_status IN ('available', 'busy', 'offline')),
      availability_days TEXT DEFAULT 'Monday - Saturday',
      availability_timings TEXT DEFAULT '09:00 AM - 06:00 PM',
      verification_status TEXT NOT NULL DEFAULT 'Pending' CHECK(verification_status IN ('Pending', 'Approved', 'Rejected')),
      rejection_reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_caregivers_category ON caregivers(service_category);
    CREATE INDEX IF NOT EXISTS idx_caregivers_verification ON caregivers(verification_status);
    CREATE INDEX IF NOT EXISTS idx_caregivers_availability ON caregivers(availability_status);
    CREATE INDEX IF NOT EXISTS idx_caregivers_user ON caregivers(user_id);
  `);

  // Safe migration for Phase 2 columns
  try {
    db.exec("ALTER TABLE caregivers ADD COLUMN availability_days TEXT DEFAULT 'Monday - Saturday'");
  } catch (e) {}
  try {
    db.exec("ALTER TABLE caregivers ADD COLUMN availability_timings TEXT DEFAULT '09:00 AM - 06:00 PM'");
  } catch (e) {}

  // 4. Bookings Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_reference TEXT UNIQUE NOT NULL,
      customer_id INTEGER NOT NULL,
      caregiver_id INTEGER NOT NULL,
      service_category TEXT NOT NULL,
      service_date TEXT NOT NULL,
      service_time TEXT NOT NULL,
      duration_hours INTEGER NOT NULL DEFAULT 4,
      service_address TEXT NOT NULL,
      city TEXT,
      state TEXT,
      special_notes TEXT,
      total_amount REAL NOT NULL,
      booking_status TEXT NOT NULL DEFAULT 'Pending' CHECK(booking_status IN ('Pending', 'Accepted', 'Rejected', 'Cancelled', 'Completed')),
      caregiver_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (caregiver_id) REFERENCES caregivers(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_caregiver ON bookings(caregiver_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(booking_status);
    CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(service_date);
  `);

  // 5. Conversations Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      caregiver_user_id INTEGER NOT NULL,
      booking_id INTEGER DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(customer_id, caregiver_user_id),
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (caregiver_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_conversations_cust ON conversations(customer_id);
    CREATE INDEX IF NOT EXISTS idx_conversations_care ON conversations(caregiver_user_id);
  `);

  // 6. Messages Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      sender_id INTEGER NOT NULL,
      message_text TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(is_read);
  `);

  // 7. Saved Caregivers Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS saved_caregivers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      caregiver_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(customer_id, caregiver_id),
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (caregiver_id) REFERENCES caregivers(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_saved_caregivers_cust ON saved_caregivers(customer_id);
  `);

  // 8. Payments Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT UNIQUE NOT NULL,
      booking_id INTEGER NOT NULL,
      payer_id INTEGER NOT NULL,
      payee_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Demo / Netbanking',
      payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded')),
      gateway_reference TEXT,
      paid_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      FOREIGN KEY (payer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (payee_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_id);
    CREATE INDEX IF NOT EXISTS idx_payments_payer ON payments(payer_id);
    CREATE INDEX IF NOT EXISTS idx_payments_payee ON payments(payee_id);
    CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(payment_status);
  `);

  // 9. Reviews Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL,
      caregiver_id INTEGER NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      review_text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible', 'hidden', 'flagged')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE,
      FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (caregiver_id) REFERENCES caregivers(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_reviews_caregiver ON reviews(caregiver_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_customer ON reviews(customer_id);
  `);

  // 10. Notifications Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, is_read);
  `);

  // 11. Admin Audit Logs Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_audit_admin ON admin_audit_logs(admin_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at);
  `);

  // 12. Mobile OTP Verifications Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS otp_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mobile_number TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'registration',
      attempts_count INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      resend_available_at DATETIME NOT NULL,
      expires_at DATETIME NOT NULL,
      is_verified INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_otp_mobile ON otp_verifications(mobile_number);
    CREATE INDEX IF NOT EXISTS idx_otp_token ON otp_verifications(verification_token);
    CREATE INDEX IF NOT EXISTS idx_otp_verified ON otp_verifications(is_verified);
  `);

  // 13. Email / Gmail Verifications Store
  db.exec(`
    CREATE TABLE IF NOT EXISTS email_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL COLLATE NOCASE,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'registration',
      attempts_count INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      resend_available_at DATETIME NOT NULL,
      expires_at DATETIME NOT NULL,
      is_verified INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_email_verif ON email_verifications(email);
    CREATE INDEX IF NOT EXISTS idx_email_token ON email_verifications(verification_token);
    CREATE INDEX IF NOT EXISTS idx_email_verified ON email_verifications(is_verified);
  `);
}

// Initialize tables
initDatabase();

module.exports = db;

