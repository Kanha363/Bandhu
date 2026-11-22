# Bandhu Caretaker — Compassionate Care, Right at Your Home

**Bandhu Caretaker** is a full-stack, enterprise-grade Caretaker & Nurse Booking web platform. It connects families with verified, licensed healthcare companions for **Elderly Care**, **Child Care**, and **Patient & Bedside Care**.

---

## 1. Project Overview & Architecture

- **Backend**: Node.js & Express.js
- **Database**: SQLite (Relational SQL with foreign key enforcement and WAL mode via `better-sqlite3`)
- **Frontend**: Clean Semantic HTML5, Tailwind CSS, Vanilla JavaScript Engine
- **Authentication**: JWT, Bcrypt password hashing, secure HTTP-Only Cookies
- **Real-Time Engine**: Socket.IO for instant messaging, unread counts, and live notifications
- **File Uploads**: Multer with strict MIME type and 5MB size limit validation
- **Security**: Parameterized SQL queries, contact masking prior to confirmed booking, role authorization guards, CSRF-resistant cookie configuration

---

## 2. Design System & Brand Identity

- **Main Tagline**: *"Compassionate Care, Right at Your Home."*
- **Supporting Text**: *"Find trusted caregivers for your loved ones. Quality care, comfort and support when you need it most."*

### Official Color Palette

| Token | Hex Code | Role |
| :--- | :--- | :--- |
| **Primary Emerald** | `#287A57` | Primary brand buttons, links, active tabs |
| **Dark Emerald** | `#1E5E43` | Hover states, dark accents |
| **Soft Mint** | `#EAF4ED` | Card backgrounds, pill badges, subtle highlights |
| **Warm Background**| `#FAF9F5` | Natural warm canvas background |
| **White** | `#FFFFFF` | Card surfaces, modals |
| **Dark Text** | `#26332D` | High-contrast readable typography |
| **Secondary Text** | `#737D76` | Supporting descriptions, metadata |
| **Border Color** | `#E7EAE6` | Crisp structural separation |

---

## 3. User Roles & Default Test Credentials

The database comes pre-seeded with realistic healthcare professionals, customers, completed reviews, and an administrator.

### A. System Administrator (Admin Portal)
- **URL**: `http://localhost:3000/admin/login`
- **Email**: `admin@bandhu.com`
- **Password**: `Admin@Bandhu2026`
- **Capabilities**: Full metrics command center, caregiver credential verification (Approve / Reject), user suspension & account management, booking oversight, review moderation, and security audit log.

### B. Customer
- **URL**: `http://localhost:3000/login`
- **Email**: `aarav@example.com`
- **Password**: `Customer@123`
- **Capabilities**: Caregiver search & discovery, booking request submission, direct real-time chat, bookmarking favorites, simulated digital payment, post-service review submission.

### C. Caregivers
- **Login URL**: `http://localhost:3000/login`
- **Password (All Caregivers)**: `Caregiver@123`

| Name | Email | Specialization | Status | Experience | Rate |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Sunita Patel** | `sunita@example.com` | Elder Care | **Approved** | 6 Years | ₹350/hr |
| **Rajesh Kumar** | `rajesh@example.com` | Patient Care | **Approved** | 8 Years | ₹480/hr |
| **Pooja Verma** | `pooja@example.com` | Child Care | **Approved** | 5 Years | ₹300/hr |
| **Deepa Iyer** | `deepa@example.com` | Elder Care | **Approved** | 10 Years | ₹500/hr |
| **Amit Joshi** | `amit@example.com` | Patient Care | **Pending** | 3 Years | ₹280/hr |
| **Meera Sen** | `meera@example.com` | Child Care | **Rejected** | 1 Year | ₹250/hr |

---

## 4. Key Workflows & Features

1. **Caregiver Discovery (`/caregivers`)**:
   - Filter by Service Category (`Elder Care`, `Child Care`, `Patient Care`).
   - Filter by Availability Status (`Available`, `Busy`).
   - Filter by Minimum Experience.
   - Sort by Experience, Hourly Price (low/high), or Verified Rating.
   - Only **Approved & Active** caregivers appear in public discovery.

2. **Real-time Chat with Safety Contact Masking (`/customer/chats`, `/caregiver/chats`)**:
   - Integrated Socket.IO messaging with fallback polling.
   - Automatic phone and email masking on pre-booking inquiries to protect parties from spam or off-platform exploitation. Full contact info automatically unlocks once a booking is accepted.

3. **Booking Lifecycle (`/customer/bookings`, `/caregiver/bookings`)**:
   - `Pending` ➔ `Accepted` / `Rejected` ➔ `Completed` / `Cancelled`.
   - Real-time notification dispatched at every lifecycle transition.

4. **Payments (`/customer/payments`, `/caregiver/payments`)**:
   - Built-in development gateway mode simulating instant card, UPI, and netbanking transactions with unique transaction references (`TXN-BND-XXXX`).
   - Pre-configured to hook into Razorpay or Stripe using `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env`.

5. **Verified Customer Reviews (`/api/reviews`)**:
   - Reviews can **only** be submitted for completed bookings by the booking's verified customer.
   - Average ratings and review counts dynamically computed and displayed on caregiver profiles and search cards.

6. **Admin Command Center (`/admin/dashboard`)**:
   - High-contrast, dark command center theme (`#0B1120`).
   - 5 Required real-time database metric cards + total volume.
   - Immediate verification queue with audit logging of every administrative decision.

---

## 5. Local Setup & Execution

### Prerequisites
- Node.js (v18 or newer recommended, tested on Node v22)
- npm

### Installation
```bash
# 1. Install dependencies
npm install

# 2. Seed development database with verified sample profiles
npm run seed

# 3. Start development server
npm start
# Server starts at http://localhost:3000
```

### Running Automated QA Test Suite
```bash
npm test
```
The automated test suite runs 20 comprehensive end-to-end integration tests covering authentication, access control, profile updates, caregiver discovery, booking workflows, chat messaging, and review posting.

---

## 6. Directory Structure

```
Newbandu/
│
├── .env                  # Environment configurations
├── .env.example          # Environment template
├── .gitignore            # Git exclusion definitions
├── package.json          # Dependencies & execution scripts
├── README.md             # Project documentation
│
├── data/
│   └── bandhu.db         # Relational SQLite database
│
├── src/
│   ├── server.js         # Express app & Socket.IO server entry
│   │
│   ├── config/
│   │   ├── db.js         # SQLite schema, tables, pragmas & WAL mode
│   │   └── seed.js       # Database seeder with realistic test data
│   │
│   ├── middleware/
│   │   ├── auth.js       # JWT & HTTP-Only cookie verification
│   │   ├── roles.js      # Role authorization enforcement
│   │   └── upload.js     # Multer file upload handling & validation
│   │
│   ├── routes/
│   │   ├── admin.js      # Administrative oversight & verification APIs
│   │   ├── auth.js       # Customer, Caregiver, and Admin auth endpoints
│   │   ├── booking.js    # Care reservation lifecycle APIs
│   │   ├── caregiver.js  # Caregiver dashboard & profile management
│   │   ├── caregivers.js # Public discovery & individual profile APIs
│   │   ├── chat.js       # Real-time conversations & message history
│   │   ├── customer.js   # Customer dashboard & bookmark management
│   │   ├── notification.js# Real-time notification APIs
│   │   ├── pages.js      # HTML View serving routes
│   │   ├── payment.js    # Transaction & payout management APIs
│   │   └── review.js     # Verified review posting & retrieval APIs
│   │
│   ├── services/
│   │   ├── notificationService.js # Database + Socket.IO broadcaster
│   │   └── socketService.js       # Socket.IO connection & room manager
│   │
│   └── utils/
│       └── masking.js    # Contact masking rules for pre-booking inquiries
│
├── public/
│   ├── css/
│   │   └── style.css     # Design system, variables, custom classes
│   ├── js/
│   │   └── app.js        # Dynamic role-based navigation, toasts & sockets
│   ├── images/
│   │   └── caregivers/   # Caregiver photography
│   └── uploads/          # Profile picture uploads
│
├── views/
│   ├── public/           # Landing, Discovery, Services, Details, About, 404
│   ├── auth/             # Login, Register Customer, Register Caregiver, Admin
│   ├── customer/         # Customer Dashboard, Bookings, Chats, Payments, etc.
│   ├── caregiver/        # Caregiver Dashboard, Requests, Bookings, Chats, etc.
│   └── admin/            # Admin Command Center, Users, Verification, etc.
│
└── test/
    └── suite.js          # 20-Point automated integration QA test suite
```

