require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

function seedDatabase() {
  console.log('--- Starting Bandhu Caretaker Database Seeding ---');

  const salt = bcrypt.genSaltSync(10);
  const adminPass = process.env.ADMIN_PASSWORD || 'Admin@Bandhu2026';
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@bandhu.com';
  const adminName = process.env.ADMIN_NAME || 'Bandhu Administrator';
  const adminPhone = process.env.ADMIN_PHONE || '+91 9876543210';

  const defaultCustPass = bcrypt.hashSync('Customer@123', salt);
  const defaultCarePass = bcrypt.hashSync('Caregiver@123', salt);
  const adminHash = bcrypt.hashSync(adminPass, salt);

  // 1. Seed or Update Admin
  const existingAdmin = db.prepare("SELECT id FROM users WHERE email = ?").get(adminEmail);
  let adminId;
  if (!existingAdmin) {
    const res = db.prepare(`
      INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status)
      VALUES (?, ?, ?, ?, 'admin', 'active')
    `).run(adminName, adminEmail, adminPhone, adminHash);
    adminId = res.lastInsertRowid;
    console.log(`Created Administrator account: ${adminEmail} (password: ${adminPass})`);
  } else {
    adminId = existingAdmin.id;
    console.log(`Admin account exists: ${adminEmail}`);
  }

  // 2. Seed Sample Customers
  const customers = [
    {
      name: 'Aarav Sharma',
      email: 'aarav@example.com',
      mobile: '+91 9123456780',
      address: 'Flat 402, Green Glen Layout, Bellandur',
      city: 'Bengaluru',
      state: 'Karnataka',
      emergency: '+91 9876500001'
    },
    {
      name: 'Priya Sharma',
      email: 'priya.sharma@example.com',
      mobile: '+91 9876501234',
      address: 'B-12 Sea View Apts, Bandra West',
      city: 'Mumbai',
      state: 'Maharashtra',
      emergency: '+91 9876500002'
    }
  ];

  const customerUserIds = {};
  for (const c of customers) {
    let user = db.prepare("SELECT id FROM users WHERE email = ?").get(c.email);
    if (!user) {
      const res = db.prepare(`
        INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status)
        VALUES (?, ?, ?, ?, 'customer', 'active')
      `).run(c.name, c.email, c.mobile, defaultCustPass);
      user = { id: res.lastInsertRowid };

      db.prepare(`
        INSERT INTO customer_profiles (user_id, address, city, state, emergency_contact)
        VALUES (?, ?, ?, ?, ?)
      `).run(user.id, c.address, c.city, c.state, c.emergency);
      console.log(`Created customer: ${c.email}`);
    }
    customerUserIds[c.email] = user.id;
  }

  // 3. Seed Sample Caregivers
  const caregiversData = [
    {
      name: 'Sunita Patel',
      email: 'sunita@example.com',
      mobile: '+91 9845123456',
      category: 'Elder Care',
      bio: 'Certified geriatric nursing assistant with 6 years experience assisting senior citizens with mobility, daily medication, vital signs, physical therapy routines, and empathetic companionship.',
      exp: 6,
      qual: 'B.Sc Nursing, Certified Geriatric Care Specialist',
      address: '12th Main, HAL 2nd Stage, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      hourly: 350,
      daily: 2600,
      avail: 'available',
      verify: 'Approved',
      photo: '/images/caregivers/elder-caregiver.jpg'
    },
    {
      name: 'Rajesh Kumar',
      email: 'rajesh@example.com',
      mobile: '+91 9731234567',
      category: 'Patient Care',
      bio: 'Experienced post-operative and ICU patient caretaker with expertise in vitals monitoring, IV medication administration, wound dressing, and post-stroke physical rehabilitation support.',
      exp: 8,
      qual: 'Diploma in General Nursing & Midwifery (GNM)',
      address: '5th Cross, 4th Block, Koramangala',
      city: 'Bengaluru',
      state: 'Karnataka',
      hourly: 450,
      daily: 3200,
      avail: 'available',
      verify: 'Approved',
      photo: '/images/caregivers/patient-caregiver.jpg'
    },
    {
      name: 'Pooja Verma',
      email: 'pooja@example.com',
      mobile: '+91 9611223344',
      category: 'Child Care',
      bio: 'Trained early childhood educator and pediatric assistant specializing in newborn care, toddler cognitive engagement, nutrition scheduling, and special child assistance.',
      exp: 5,
      qual: 'Early Childhood Care and Education (ECCE) Diploma',
      address: 'Sector 3, 27th Main, HSR Layout',
      city: 'Bengaluru',
      state: 'Karnataka',
      hourly: 300,
      daily: 2200,
      avail: 'available',
      verify: 'Approved',
      photo: '/images/caregivers/child-caregiver.jpg'
    },
    {
      name: 'Deepa Iyer',
      email: 'deepa@example.com',
      mobile: '+91 9900112233',
      category: 'Elder Care',
      bio: 'Senior nurse specializing in dementia and Alzheimer patient care, palliative hospice care, and home mobility therapy with over a decade of compassionate hospital and home care experience.',
      exp: 10,
      qual: 'M.Sc Nursing, Dementia Care Certified',
      address: '4th T Block, Jayanagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      hourly: 500,
      daily: 3800,
      avail: 'busy',
      verify: 'Approved',
      photo: '/images/caregivers/elder-caregiver.jpg'
    },
    {
      name: 'Amit Joshi',
      email: 'amit@example.com',
      mobile: '+91 9886543210',
      category: 'Patient Care',
      bio: 'Enthusiastic patient care technician with hands-on hospital ward experience. Eager to provide dedicated bedside care, hygiene assistance, and health parameter tracking.',
      exp: 3,
      qual: 'B.Sc Medical Laboratory Technology & Patient Care Tech',
      address: 'BTM 2nd Stage',
      city: 'Bengaluru',
      state: 'Karnataka',
      hourly: 280,
      daily: 2000,
      avail: 'available',
      verify: 'Pending',
      photo: '/images/caregivers/patient-caregiver.jpg'
    },
    {
      name: 'Meera Sen',
      email: 'meera@example.com',
      mobile: '+91 9776543210',
      category: 'Child Care',
      bio: 'Child caregiver with 1 year informal babysitting experience.',
      exp: 1,
      qual: 'High School Diploma, First Aid Certificate',
      address: 'Malleshwaram',
      city: 'Bengaluru',
      state: 'Karnataka',
      hourly: 250,
      daily: 1800,
      avail: 'offline',
      verify: 'Rejected',
      rejectionReason: 'Incomplete certification documents and unverified employment history references.',
      photo: '/images/caregivers/child-caregiver.jpg'
    }
  ];

  const caregiverRecords = {};
  for (const cg of caregiversData) {
    let user = db.prepare("SELECT id FROM users WHERE email = ?").get(cg.email);
    if (!user) {
      const res = db.prepare(`
        INSERT INTO users (full_name, email, mobile_number, password_hash, role, profile_photo, account_status)
        VALUES (?, ?, ?, ?, 'caregiver', ?, 'active')
      `).run(cg.name, cg.email, cg.mobile, defaultCarePass, cg.photo);
      user = { id: res.lastInsertRowid };

      const cgres = db.prepare(`
        INSERT INTO caregivers (
          user_id, service_category, bio, experience_years, qualification,
          address, city, state, hourly_rate, daily_rate,
          availability_status, verification_status, rejection_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        user.id, cg.category, cg.bio, cg.exp, cg.qual,
        cg.address, cg.city, cg.state, cg.hourly, cg.daily,
        cg.avail, cg.verify, cg.rejectionReason || null
      );

      caregiverRecords[cg.email] = {
        userId: user.id,
        caregiverId: cgres.lastInsertRowid
      };
      console.log(`Created caregiver: ${cg.email} (Status: ${cg.verify})`);
    } else {
      const existingCg = db.prepare("SELECT id FROM caregivers WHERE user_id = ?").get(user.id);
      caregiverRecords[cg.email] = {
        userId: user.id,
        caregiverId: existingCg ? existingCg.id : null
      };
    }
  }

  // 4. Seed Completed Booking, Payment & Review
  const aaravId = customerUserIds['aarav@example.com'];
  const rajeshCg = caregiverRecords['rajesh@example.com'];
  const sunitaCg = caregiverRecords['sunita@example.com'];
  const poojaCg = caregiverRecords['pooja@example.com'];

  if (aaravId && rajeshCg && rajeshCg.caregiverId) {
    const existingBooking = db.prepare("SELECT id FROM bookings WHERE booking_reference = 'BND-2026-0001'").get();
    if (!existingBooking) {
      const bRes = db.prepare(`
        INSERT INTO bookings (
          booking_reference, customer_id, caregiver_id, service_category,
          service_date, service_time, duration_hours, service_address,
          city, state, special_notes, total_amount, booking_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'BND-2026-0001',
        aaravId,
        rajeshCg.caregiverId,
        'Patient Care',
        '2026-10-20',
        '09:00 AM',
        8,
        'Flat 402, Green Glen Layout, Bellandur',
        'Bengaluru',
        'Karnataka',
        'Post-operative monitoring for knee replacement surgery.',
        3600.00,
        'Completed'
      );

      const bookingId = bRes.lastInsertRowid;

      // Seed Payment
      db.prepare(`
        INSERT INTO payments (
          transaction_id, booking_id, payer_id, payee_id,
          amount, payment_method, payment_status, paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `).run(
        'TXN-BND-981203',
        bookingId,
        aaravId,
        rajeshCg.userId,
        3600.00,
        'UPI / Netbanking (Demo)',
        'Paid'
      );

      // Seed Genuine Review
      db.prepare(`
        INSERT INTO reviews (
          booking_id, customer_id, caregiver_id, rating, review_text, status
        ) VALUES (?, ?, ?, ?, ?, 'visible')
      `).run(
        bookingId,
        aaravId,
        rajeshCg.caregiverId,
        5,
        'Rajesh provided exceptional post-operative care for my father. Very punctual, professional, and took great care with medication schedules and physical therapy support.'
      );
      console.log('Seeded completed booking, payment & genuine review for Rajesh Kumar');
    }
  }

  // 5. Seed Accepted Booking
  if (aaravId && sunitaCg && sunitaCg.caregiverId) {
    const existingSunitaBooking = db.prepare("SELECT id FROM bookings WHERE booking_reference = 'BND-2026-0002'").get();
    if (!existingSunitaBooking) {
      const bRes2 = db.prepare(`
        INSERT INTO bookings (
          booking_reference, customer_id, caregiver_id, service_category,
          service_date, service_time, duration_hours, service_address,
          city, state, special_notes, total_amount, booking_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'BND-2026-0002',
        aaravId,
        sunitaCg.caregiverId,
        'Elder Care',
        '2026-11-12',
        '10:00 AM',
        4,
        'Flat 402, Green Glen Layout, Bellandur',
        'Bengaluru',
        'Karnataka',
        'Senior mobility assistance and companion evening walk.',
        1400.00,
        'Accepted'
      );

      db.prepare(`
        INSERT INTO payments (
          transaction_id, booking_id, payer_id, payee_id,
          amount, payment_method, payment_status, paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      `).run(
        'TXN-BND-981204',
        bRes2.lastInsertRowid,
        aaravId,
        sunitaCg.userId,
        1400.00,
        'Card (Demo)',
        'Paid'
      );
      console.log('Seeded accepted booking for Sunita Patel');
    }
  }

  // 6. Seed Pending Booking Request
  if (aaravId && poojaCg && poojaCg.caregiverId) {
    const existingPoojaBooking = db.prepare("SELECT id FROM bookings WHERE booking_reference = 'BND-2026-0003'").get();
    if (!existingPoojaBooking) {
      db.prepare(`
        INSERT INTO bookings (
          booking_reference, customer_id, caregiver_id, service_category,
          service_date, service_time, duration_hours, service_address,
          city, state, special_notes, total_amount, booking_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        'BND-2026-0003',
        aaravId,
        poojaCg.caregiverId,
        'Child Care',
        '2026-11-15',
        '02:00 PM',
        4,
        'Flat 402, Green Glen Layout, Bellandur',
        'Bengaluru',
        'Karnataka',
        'Toddler care and creative engagement for 3-year-old while parents are at an office event.',
        1200.00,
        'Pending'
      );
      console.log('Seeded pending booking request for Pooja Verma');
    }
  }

  // 7. Seed Conversations & Messages
  if (aaravId && sunitaCg && sunitaCg.userId) {
    let conv = db.prepare("SELECT id FROM conversations WHERE customer_id = ? AND caregiver_user_id = ?").get(aaravId, sunitaCg.userId);
    if (!conv) {
      const cRes = db.prepare(`
        INSERT INTO conversations (customer_id, caregiver_user_id)
        VALUES (?, ?)
      `).run(aaravId, sunitaCg.userId);
      conv = { id: cRes.lastInsertRowid };

      db.prepare(`
        INSERT INTO messages (conversation_id, sender_id, message_text, is_read, created_at)
        VALUES (?, ?, ?, 1, datetime('now', '-2 hours'))
      `).run(conv.id, aaravId, 'Namaste Sunita ji, we are looking for compassionate assistance for my grandmother on weekdays.');

      db.prepare(`
        INSERT INTO messages (conversation_id, sender_id, message_text, is_read, created_at)
        VALUES (?, ?, ?, 1, datetime('now', '-1 hour'))
      `).run(conv.id, sunitaCg.userId, 'Namaste Aarav ji! Yes, I specialize in geriatric care and mobility support. I would be glad to help.');
      console.log('Seeded initial conversation and messages with Sunita Patel');
    }
  }

  // 8. Seed Saved Caregiver
  if (aaravId && sunitaCg && sunitaCg.caregiverId) {
    const savedCheck = db.prepare("SELECT id FROM saved_caregivers WHERE customer_id = ? AND caregiver_id = ?").get(aaravId, sunitaCg.caregiverId);
    if (!savedCheck) {
      db.prepare(`
        INSERT INTO saved_caregivers (customer_id, caregiver_id)
        VALUES (?, ?)
      `).run(aaravId, sunitaCg.caregiverId);
      console.log('Saved Sunita Patel to Aarav favorites');
    }
  }

  // 9. Seed Notifications
  if (aaravId) {
    const notifCheck = db.prepare("SELECT id FROM notifications WHERE user_id = ? LIMIT 1").get(aaravId);
    if (!notifCheck) {
      db.prepare(`
        INSERT INTO notifications (user_id, type, title, message, link, is_read)
        VALUES (?, ?, ?, ?, ?, 0)
      `).run(
        aaravId,
        'booking_accepted',
        'Booking Accepted',
        'Sunita Patel has accepted your booking request for Elder Care on Nov 12, 2026.',
        '/customer/bookings'
      );
      console.log('Seeded sample notification for Aarav');
    }
  }

  console.log('--- Database Seeding Completed Successfully ---');
}

if (require.main === module) {
  seedDatabase();
  process.exit(0);
}

module.exports = seedDatabase;

