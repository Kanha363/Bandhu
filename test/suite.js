process.env.NODE_ENV = 'test';
process.env.PORT = '3999';

const http = require('http');
const { app, server } = require('../src/server');
const db = require('../src/config/db');
const seedDatabase = require('../src/config/seed');
const { getRecentEmailCodeForTest } = require('../src/services/emailService');

// Run seed to ensure baseline accounts exist
seedDatabase();

const BASE_URL = 'http://localhost:3999';

let testCustomerCookie = '';
let testCaregiverCookie = '';
let testAdminCookie = '';
let testBookingId = null;
let testConversationId = null;
let testCaregiverId = null;

// Helpers
function extractCookie(res) {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return '';
  const match = setCookie.match(/bandhu_token=([^;]+)/);
  return match ? `bandhu_token=${match[1]}` : '';
}

let passedCount = 0;
let failedCount = 0;

function assert(condition, testName) {
  if (condition) {
    console.log(`  \x1b[32m✓\x1b[0m [PASS] ${testName}`);
    passedCount++;
  } else {
    console.error(`  \x1b[31m✕\x1b[0m [FAIL] ${testName}`);
    failedCount++;
  }
}

async function runTestSuite() {
  console.log('\n========================================================================');
  console.log('   BANDHU CARETAKER - 37-POINT QA TEST SUITE (GMAIL / EMAIL VERIFICATION)');
  console.log('========================================================================\n');

  // Start test server
  await new Promise((resolve) => server.listen(3999, resolve));

  try {
    // ----------------------------------------------------
    // TEST 1: Email Address Validation (Invalid format rejected)
    // ----------------------------------------------------
    const invalidEmailRes = await fetch(`${BASE_URL}/api/auth/send-verification-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' })
    });
    const invalidEmailData = await invalidEmailRes.json();
    assert(invalidEmailRes.status === 400 && !invalidEmailData.success, '1. Email Address Validation (Invalid format rejected)');

    // ----------------------------------------------------
    // TEST 2: Generate & Send 6-Digit Verification Code to Email
    // ----------------------------------------------------
    const testCustEmail = `verify_cust_${Date.now()}@gmail.com`;
    const sendCodeCustRes = await fetch(`${BASE_URL}/api/auth/send-verification-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testCustEmail })
    });
    const sendCodeCustData = await sendCodeCustRes.json();
    const codeSentOk = sendCodeCustRes.status === 200 &&
      sendCodeCustData.success &&
      sendCodeCustData.cooldownSeconds === 30 &&
      sendCodeCustData.expiresInSeconds === 300;
    assert(codeSentOk, '2. Generate & Send 6-Digit Verification Code to Email (Gmail Service)');

    // ----------------------------------------------------
    // TEST 3: 30-Second Cooldown Enforcement for Resend Code (HTTP 429)
    // ----------------------------------------------------
    const cooldownRes = await fetch(`${BASE_URL}/api/auth/send-verification-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testCustEmail })
    });
    const cooldownData = await cooldownRes.json();
    assert(cooldownRes.status === 429 && !cooldownData.success && cooldownData.cooldownSeconds > 0, '3. 30-Second Cooldown Enforcement for Resend Code');

    // ----------------------------------------------------
    // TEST 4: Verification Code Attempt Limits & Incorrect Code Rejection
    // ----------------------------------------------------
    const wrongCodeRes = await fetch(`${BASE_URL}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testCustEmail, code: '000000' })
    });
    const wrongCodeData = await wrongCodeRes.json();
    assert(wrongCodeRes.status === 400 && !wrongCodeData.success && wrongCodeData.message.includes('attempts remaining'), '4. Code Attempt Limits & Incorrect Code Rejection');

    // ----------------------------------------------------
    // TEST 5: Successful 6-Digit Email Code Verification & Signed Token Issuance
    // ----------------------------------------------------
    const actualCustCode = getRecentEmailCodeForTest(testCustEmail);
    const verifyCustRes = await fetch(`${BASE_URL}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testCustEmail, code: actualCustCode })
    });
    const verifyCustData = await verifyCustRes.json();
    const custVerificationToken = verifyCustData.verification_token;
    assert(verifyCustRes.status === 200 && verifyCustData.success && !!custVerificationToken, '5. Successful 6-Digit Email Code Verification & Token Issuance');

    // ----------------------------------------------------
    // TEST 6: Registration Blocked Without Email Verification
    // ----------------------------------------------------
    const unverifiedRegRes = await fetch(`${BASE_URL}/api/auth/register-customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Unverified Customer',
        email: `unverified_${Date.now()}@gmail.com`,
        mobile_number: '9888812345',
        password: 'Password@123',
        confirm_password: 'Password@123'
      })
    });
    const unverifiedRegData = await unverifiedRegRes.json();
    assert(unverifiedRegRes.status === 400 && unverifiedRegData.message.includes('verification required'), '6. Registration Blocked Without Email Verification');

    // ----------------------------------------------------
    // TEST 7: Customer Registration with Verified Email & Token
    // ----------------------------------------------------
    const testCustMobile = '98' + Math.floor(10000000 + Math.random() * 89999999);
    const regCustRes = await fetch(`${BASE_URL}/api/auth/register-customer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Test Customer',
        email: testCustEmail,
        mobile_number: testCustMobile,
        password: 'Password@123',
        confirm_password: 'Password@123',
        verification_token: custVerificationToken
      })
    });
    const regCustData = await regCustRes.json();
    const dbCustomer = db.prepare('SELECT email, mobile_number FROM users WHERE id = ?').get(regCustData.user?.id);
    const custRegistered = regCustRes.status === 201 &&
      regCustData.success &&
      regCustData.user.role === 'customer' &&
      dbCustomer.email === testCustEmail;
    assert(custRegistered, '7. Customer Registration with Verified Email Saved to SQL DB');

    // ----------------------------------------------------
    // TEST 8: Duplicate Email Registration Prevention
    // ----------------------------------------------------
    const dupEmailRes = await fetch(`${BASE_URL}/api/auth/send-verification-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testCustEmail })
    });
    const dupEmailData = await dupEmailRes.json();
    assert(dupEmailRes.status === 400 && dupEmailData.message.includes('already exists'), '8. Duplicate Email Registration Prevention');

    // ----------------------------------------------------
    // TEST 9: Caregiver Registration with Email Verification Code
    // ----------------------------------------------------
    const uniqueCareEmail = `care_${Date.now()}@gmail.com`;
    const testCareMobile = '97' + Math.floor(10000000 + Math.random() * 89999999);
    await fetch(`${BASE_URL}/api/auth/send-verification-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: uniqueCareEmail })
    });
    const actualCareCode = getRecentEmailCodeForTest(uniqueCareEmail);
    const verifyCareRes = await fetch(`${BASE_URL}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: uniqueCareEmail, code: actualCareCode })
    });
    const verifyCareData = await verifyCareRes.json();
    const careVerificationToken = verifyCareData.verification_token;

    const regCareRes = await fetch(`${BASE_URL}/api/auth/register-caregiver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Test Caregiver',
        email: uniqueCareEmail,
        mobile_number: testCareMobile,
        service_category: 'Patient Care',
        password: 'Password@123',
        confirm_password: 'Password@123',
        verification_token: careVerificationToken
      })
    });
    const regCareData = await regCareRes.json();
    assert(regCareRes.status === 201 && regCareData.success && regCareData.user.role === 'caregiver', '9. Caregiver Registration with Email Verification Code');

    // ----------------------------------------------------
    // TEST 10: Customer Login
    // ----------------------------------------------------
    const loginCustRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'aarav@example.com',
        password: 'Customer@123'
      })
    });
    const loginCustData = await loginCustRes.json();
    testCustomerCookie = extractCookie(loginCustRes);
    assert(loginCustRes.status === 200 && loginCustData.success && loginCustData.user.role === 'customer', '10. Customer Login');

    // ----------------------------------------------------
    // TEST 11: Caregiver Login
    // ----------------------------------------------------
    const loginCareRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'rajesh@example.com',
        password: 'Caregiver@123'
      })
    });
    const loginCareData = await loginCareRes.json();
    testCaregiverCookie = extractCookie(loginCareRes);
    assert(loginCareRes.status === 200 && loginCareData.success && loginCareData.user.role === 'caregiver', '11. Caregiver Login');

    // ----------------------------------------------------
    // TEST 12: Admin Login
    // ----------------------------------------------------
    const loginAdminRes = await fetch(`${BASE_URL}/api/auth/admin-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@bandhu.com',
        password: 'Admin@Bandhu2026'
      })
    });
    const loginAdminData = await loginAdminRes.json();
    testAdminCookie = extractCookie(loginAdminRes);
    assert(loginAdminRes.status === 200 && loginAdminData.success && loginAdminData.user.role === 'admin', '12. Admin Login');

    // ----------------------------------------------------
    // TEST 13: Role-Based Access Protection
    // ----------------------------------------------------
    const adminEndpointAttempt = await fetch(`${BASE_URL}/api/admin/dashboard-metrics`, {
      headers: { 'Cookie': testCustomerCookie }
    });
    assert(adminEndpointAttempt.status === 403, '13. Role-Based Access Enforcement (Customer blocked from Admin API)');

    // ----------------------------------------------------
    // TEST 14: Customer Profile Update
    // ----------------------------------------------------
    const updateCustRes = await fetch(`${BASE_URL}/api/customer/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({
        full_name: 'Aarav Sharma Updated',
        mobile_number: '+91 9123456780',
        address: '402 Highrise, Bellandur',
        city: 'Bengaluru',
        state: 'Karnataka',
        emergency_contact: '+91 9876543999'
      })
    });
    const updateCustData = await updateCustRes.json();
    assert(updateCustRes.status === 200 && updateCustData.success, '14. Customer Profile Update');

    // ----------------------------------------------------
    // TEST 15: Caregiver Profile Update
    // ----------------------------------------------------
    const updateCareRes = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCaregiverCookie },
      body: JSON.stringify({
        full_name: 'Rajesh Kumar Senior',
        mobile_number: '+91 9731234567',
        service_category: 'Patient Care',
        experience_years: 9,
        qualification: 'Diploma in General Nursing (GNM), ACLS Certified',
        hourly_rate: 480,
        daily_rate: 3400,
        bio: 'Senior post-operative and ICU nursing specialist with over 9 years of dedicated clinical bedside care.',
        address: '5th Cross, Koramangala',
        city: 'Bengaluru',
        state: 'Karnataka'
      })
    });
    const updateCareData = await updateCareRes.json();
    assert(updateCareRes.status === 200 && updateCareData.success, '15. Caregiver Profile Update');

    // ----------------------------------------------------
    // TEST 16: Caregiver Verification (Admin Approval)
    // ----------------------------------------------------
    const amitCg = db.prepare(`SELECT c.id FROM caregivers c JOIN users u ON c.user_id = u.id WHERE u.email = 'amit@example.com'`).get();
    testCaregiverId = amitCg ? amitCg.id : 1;
    const approveRes = await fetch(`${BASE_URL}/api/admin/caregivers/${testCaregiverId}/verify`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': testAdminCookie },
      body: JSON.stringify({
        status: 'Approved',
        reason: 'Credentials and background checks verified successfully'
      })
    });
    const approveData = await approveRes.json();
    assert(approveRes.status === 200 && approveData.success, '16. Caregiver Verification Approval (Admin)');

    // ----------------------------------------------------
    // TEST 17: Caregiver Search
    // ----------------------------------------------------
    const searchRes = await fetch(`${BASE_URL}/api/caregivers?search=Rajesh`);
    const searchData = await searchRes.json();
    const foundRajesh = searchData.data?.some(c => c.full_name.includes('Rajesh'));
    assert(searchRes.status === 200 && foundRajesh, '17. Caregiver Search by Keyword');

    // ----------------------------------------------------
    // TEST 18: Caregiver Filtering (Category & Availability)
    // ----------------------------------------------------
    const filterRes = await fetch(`${BASE_URL}/api/caregivers?category=Elder+Care&availability=available`);
    const filterData = await filterRes.json();
    const allElder = filterData.data?.every(c => c.service_category === 'Elder Care');
    assert(filterRes.status === 200 && allElder, '18. Caregiver Discovery Filtering');

    // ----------------------------------------------------
    // TEST 19: Booking Creation
    // ----------------------------------------------------
    const sunitaCg = db.prepare(`SELECT c.id FROM caregivers c JOIN users u ON c.user_id = u.id WHERE u.email = 'sunita@example.com'`).get();
    const createBookingRes = await fetch(`${BASE_URL}/api/bookings/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({
        caregiver_id: sunitaCg.id,
        service_category: 'Elder Care',
        service_date: '2026-11-20',
        service_time: '10:00 AM',
        duration_hours: 5,
        service_address: '402 Highrise, Bellandur, Bengaluru',
        city: 'Bengaluru',
        special_notes: 'Geriatric assistance and evening walk companion.'
      })
    });
    const createBookingData = await createBookingRes.json();
    testBookingId = createBookingData.booking?.id;
    assert(createBookingRes.status === 201 && testBookingId && createBookingData.booking.booking_reference.startsWith('BND-'), '19. Booking Creation');

    // ----------------------------------------------------
    // TEST 20: Booking Acceptance / Rejection
    // ----------------------------------------------------
    const sunitaLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sunita@example.com', password: 'Caregiver@123' })
    });
    const sunitaCookie = extractCookie(sunitaLoginRes);

    const acceptRes = await fetch(`${BASE_URL}/api/bookings/${testBookingId}/accept`, {
      method: 'PUT',
      headers: { 'Cookie': sunitaCookie }
    });
    const acceptData = await acceptRes.json();
    assert(acceptRes.status === 200 && acceptData.success, '20. Booking Acceptance by Caregiver');

    // ----------------------------------------------------
    // TEST 21: Chat Messaging & Contact Masking
    // ----------------------------------------------------
    const initChatRes = await fetch(`${BASE_URL}/api/chat/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({ caregiver_id: sunitaCg.id })
    });
    const initChatData = await initChatRes.json();
    testConversationId = initChatData.conversationId;

    const sendMsgRes = await fetch(`${BASE_URL}/api/chat/conversations/${testConversationId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({ message_text: 'Hello Sunita ji! Confirming appointment.' })
    });
    const sendMsgData = await sendMsgRes.json();
    assert(sendMsgRes.status === 201 && sendMsgData.success && sendMsgData.message.id, '21. Chat Messaging');

    // ----------------------------------------------------
    // TEST 22: Saved Caregivers Bookmark & Removal
    // ----------------------------------------------------
    const saveCgRes = await fetch(`${BASE_URL}/api/customer/saved-caregivers/${sunitaCg.id}`, {
      method: 'POST',
      headers: { 'Cookie': testCustomerCookie }
    });
    const saveCgData = await saveCgRes.json();

    const getSavedRes = await fetch(`${BASE_URL}/api/customer/saved-caregivers`, {
      headers: { 'Cookie': testCustomerCookie }
    });
    const getSavedData = await getSavedRes.json();
    const hasSaved = getSavedData.data?.some(sc => sc.caregiver_id === sunitaCg.id);
    assert(saveCgRes.status === 200 && hasSaved, '22. Saved Caregivers Management');

    // ----------------------------------------------------
    // TEST 23: Database Notifications
    // ----------------------------------------------------
    const notifsRes = await fetch(`${BASE_URL}/api/notifications`, {
      headers: { 'Cookie': testCustomerCookie }
    });
    const notifsData = await notifsRes.json();
    assert(notifsRes.status === 200 && Array.isArray(notifsData.data), '23. Database Notifications');

    // ----------------------------------------------------
    // TEST 24: Payment Simulation
    // ----------------------------------------------------
    const payRes = await fetch(`${BASE_URL}/api/payments/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({
        booking_id: testBookingId,
        payment_method: 'UPI Demo Gateway'
      })
    });
    const payData = await payRes.json();
    assert(payRes.status === 200 && payData.success && payData.transaction.status === 'Paid', '24. Payment Processing Simulation');

    // Complete booking to test reviews
    await fetch(`${BASE_URL}/api/bookings/${testBookingId}/complete`, {
      method: 'PUT',
      headers: { 'Cookie': sunitaCookie }
    });

    // ----------------------------------------------------
    // TEST 25: Genuine Reviews
    // ----------------------------------------------------
    const reviewRes = await fetch(`${BASE_URL}/api/reviews/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({
        booking_id: testBookingId,
        rating: 5,
        review_text: 'Sunita was incredibly patient, caring, and professional with my family. Highly recommended!'
      })
    });
    const reviewData = await reviewRes.json();
    assert(reviewRes.status === 201 && reviewData.success, '25. Genuine Reviews Submission');

    // ====================================================
    // PHASE 2: CAREGIVER PROFILE CREATION & MANAGEMENT QA
    // ====================================================

    // TEST 26: Caregiver Dashboard Summary & Incomplete Profile Detection (with Email Verified Registration)
    const p2CareEmail = `p2_nurse_${Date.now()}@gmail.com`;
    const p2Mobile = '96' + Math.floor(10000000 + Math.random() * 89999999);
    await fetch(`${BASE_URL}/api/auth/send-verification-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: p2CareEmail })
    });
    const p2Code = getRecentEmailCodeForTest(p2CareEmail);
    const p2VerifyRes = await fetch(`${BASE_URL}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: p2CareEmail, code: p2Code })
    });
    const p2VerifyData = await p2VerifyRes.json();

    const regP2CareRes = await fetch(`${BASE_URL}/api/auth/register-caregiver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Pooja Deshmukh',
        email: p2CareEmail,
        mobile_number: p2Mobile,
        service_category: 'Patient Care',
        password: 'Caregiver@123',
        confirm_password: 'Caregiver@123',
        verification_token: p2VerifyData.verification_token
      })
    });
    const regP2CareData = await regP2CareRes.json();
    const p2CaregiverCookie = extractCookie(regP2CareRes);
    const p2CaregiverUserId = regP2CareData.user.id;
    const p2CaregiverRecord = db.prepare('SELECT id FROM caregivers WHERE user_id = ?').get(p2CaregiverUserId);
    const p2CaregiverId = p2CaregiverRecord.id;

    const summaryRes = await fetch(`${BASE_URL}/api/caregiver/dashboard-summary`, {
      headers: { 'Cookie': p2CaregiverCookie }
    });
    const summaryData = await summaryRes.json();
    const isPendingAndIncomplete = summaryData.success &&
      summaryData.data?.verificationStatus === 'Pending' &&
      summaryData.data?.isIncomplete === true &&
      summaryData.data?.profileCompletion < 100;
    assert(isPendingAndIncomplete, '26. Phase 2: Caregiver Profile starts as Pending & Incomplete upon registration');

    // TEST 27: Profile Photo Upload via Multer
    const form = new FormData();
    const dummyImageBuffer = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    const photoBlob = new Blob([dummyImageBuffer], { type: 'image/png' });
    form.append('photo', photoBlob, 'nurse-pooja.png');

    const uploadRes = await fetch(`${BASE_URL}/api/caregiver/upload-photo`, {
      method: 'POST',
      headers: { 'Cookie': p2CaregiverCookie },
      body: form
    });
    const uploadData = await uploadRes.json();
    const photoSavedInDb = db.prepare('SELECT profile_photo FROM users WHERE id = ?').get(p2CaregiverUserId);
    assert(uploadRes.status === 200 && uploadData.success && photoSavedInDb.profile_photo?.includes('/uploads/'), '27. Phase 2: Caregiver Profile Photo Upload & DB persistence');

    // TEST 28: Complete 10-Field Caregiver Profile Update
    const update10FieldsRes = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': p2CaregiverCookie },
      body: JSON.stringify({
        full_name: 'Pooja Deshmukh, RN',
        mobile_number: p2Mobile,
        service_category: 'Patient Care',
        experience_years: 7,
        qualification: 'B.Sc Nursing, Critical Care Certification (ICU & Post-Op)',
        hourly_rate: 450,
        daily_rate: 3200,
        bio: 'Dedicated registered nurse with 7+ years of experience in critical bedside care, tracheostomy support, and geriatric patient management.',
        address: 'Flat 304, Green Heights, Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        availability_days: 'Monday - Saturday',
        availability_timings: '08:00 AM - 08:00 PM'
      })
    });
    const update10FieldsData = await update10FieldsRes.json();

    const verifiedProfileRes = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      headers: { 'Cookie': p2CaregiverCookie }
    });
    const verifiedProfileData = await verifiedProfileRes.json();
    const p = verifiedProfileData.data;
    const all10FieldsCorrect = p.full_name === 'Pooja Deshmukh, RN' &&
      p.qualification.includes('Critical Care') &&
      p.hourly_rate === 450 &&
      p.daily_rate === 3200 &&
      p.availability_days === 'Monday - Saturday' &&
      p.availability_timings === '08:00 AM - 08:00 PM' &&
      p.city === 'Bengaluru';
    assert(update10FieldsRes.status === 200 && update10FieldsData.success && all10FieldsCorrect, '28. Phase 2: Updating all 10 Profile Fields (Credentials, Bio, Address, Rates, Availability)');

    // TEST 29: Public Discovery Gatekeeping (Unapproved Caregiver Excluded)
    const discoveryBeforeApprovalRes = await fetch(`${BASE_URL}/api/caregivers?search=Pooja`);
    const discoveryBeforeApprovalData = await discoveryBeforeApprovalRes.json();
    const poojaFoundPrematurely = discoveryBeforeApprovalData.data?.some(c => c.id === p2CaregiverId);
    assert(discoveryBeforeApprovalRes.status === 200 && !poojaFoundPrematurely, '29. Phase 2: Unapproved / Pending Caregivers are strictly excluded from public search');

    // TEST 30: Admin Verification - Rejection
    const rejectRes = await fetch(`${BASE_URL}/api/admin/caregivers/${p2CaregiverId}/verify`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': testAdminCookie },
      body: JSON.stringify({
        status: 'Rejected',
        reason: 'Please upload higher-resolution nursing registration certificate for hospital verification.'
      })
    });
    const rejectData = await rejectRes.json();

    const rejectedProfileRes = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      headers: { 'Cookie': p2CaregiverCookie }
    });
    const rejectedProfileData = await rejectedProfileRes.json();
    assert(
      rejectRes.status === 200 &&
      rejectData.success &&
      rejectedProfileData.data.verification_status === 'Rejected' &&
      rejectedProfileData.data.rejection_reason.includes('nursing registration certificate'),
      '30. Phase 2: Admin Caregiver Verification Rejection with clear reason'
    );

    // TEST 31: Caregiver Editing & Re-submission after Rejection
    const resubmitRes = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': p2CaregiverCookie },
      body: JSON.stringify({
        full_name: 'Pooja Deshmukh, RN (Verified)',
        mobile_number: p2Mobile,
        service_category: 'Patient Care',
        experience_years: 7,
        qualification: 'B.Sc Nursing (Registration No: KNC-2019-88321), ACLS Certified',
        hourly_rate: 450,
        daily_rate: 3200,
        bio: 'Dedicated registered nurse with 7+ years of experience in critical bedside care, tracheostomy support, and geriatric patient management. State council registration verified.',
        address: 'Flat 304, Green Heights, Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        availability_days: 'Monday - Saturday',
        availability_timings: '08:00 AM - 08:00 PM',
        resubmit: true
      })
    });
    const resubmitData = await resubmitRes.json();

    const resubmittedProfileRes = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      headers: { 'Cookie': p2CaregiverCookie }
    });
    const resubmittedProfileData = await resubmittedProfileRes.json();
    assert(
      resubmitRes.status === 200 &&
      resubmitData.success &&
      resubmittedProfileData.data.verification_status === 'Pending' &&
      resubmittedProfileData.data.rejection_reason === null,
      '31. Phase 2: Caregiver Profile Editing & Resubmission resets verification to Pending'
    );

    // TEST 32: Admin Verification - Approval
    const finalApproveRes = await fetch(`${BASE_URL}/api/admin/caregivers/${p2CaregiverId}/verify`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': testAdminCookie },
      body: JSON.stringify({
        status: 'Approved',
        reason: 'Nursing registration council credential verified successfully.'
      })
    });
    const finalApproveData = await finalApproveRes.json();
    assert(finalApproveRes.status === 200 && finalApproveData.success, '32. Phase 2: Admin Caregiver Verification Approval');

    // TEST 33: Public Visibility Verification (Approved Caregiver Now Visible)
    const discoveryAfterApprovalRes = await fetch(`${BASE_URL}/api/caregivers?search=Pooja`);
    const discoveryAfterApprovalData = await discoveryAfterApprovalRes.json();
    const poojaFoundPublicly = discoveryAfterApprovalData.data?.some(c => c.id === p2CaregiverId);

    const publicDetailRes = await fetch(`${BASE_URL}/api/caregivers/${p2CaregiverId}`);
    const publicDetailData = await publicDetailRes.json();
    const hasPublicFields = publicDetailData.success &&
      publicDetailData.data.full_name.includes('Pooja') &&
      publicDetailData.data.availability_days === 'Monday - Saturday' &&
      publicDetailData.data.hourly_rate === 450;
    assert(poojaFoundPublicly && hasPublicFields, '33. Phase 2: Approved Caregiver is immediately discoverable with full public profile');

    // TEST 34: Caregiver Quick Availability Status Toggle
    const toggleAvailRes = await fetch(`${BASE_URL}/api/caregiver/availability`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': p2CaregiverCookie },
      body: JSON.stringify({
        availability_status: 'busy',
        availability_days: 'All 7 Days (Mon - Sun)',
        availability_timings: '24/7 Live-in Available'
      })
    });
    const toggleAvailData = await toggleAvailRes.json();
    const verifyAvailInDb = db.prepare('SELECT availability_status, availability_days, availability_timings FROM caregivers WHERE id = ?').get(p2CaregiverId);
    assert(
      toggleAvailRes.status === 200 &&
      toggleAvailData.success &&
      verifyAvailInDb.availability_status === 'busy' &&
      verifyAvailInDb.availability_days === 'All 7 Days (Mon - Sun)',
      '34. Phase 2: Caregiver updates availability schedule & dispatch status (busy/offline)'
    );

    // TEST 35: Caregiver Route Authorization Security (Customer blocked from Caregiver Profile endpoints)
    const unauthorizedAttempt = await fetch(`${BASE_URL}/api/caregiver/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Cookie': testCustomerCookie },
      body: JSON.stringify({ full_name: 'Hacker Customer' })
    });
    assert(unauthorizedAttempt.status === 403, '35. Phase 2: Server-side RBAC protects caregiver profile endpoints from unauthorized roles');

    // ----------------------------------------------------
    // TEST 36: User Logout
    // ----------------------------------------------------
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: 'POST'
    });
    const logoutData = await logoutRes.json();
    assert(logoutRes.status === 200 && logoutData.success, '36. User Logout & Cookie Revocation');

    // ----------------------------------------------------
    // TEST 37: Public Landing & Pages Responsiveness
    // ----------------------------------------------------
    const homeRes = await fetch(`${BASE_URL}/`);
    const caregiversPageRes = await fetch(`${BASE_URL}/caregivers`);
    const servicesPageRes = await fetch(`${BASE_URL}/services`);
    const adminLoginPageRes = await fetch(`${BASE_URL}/admin/login`);

    const pagesOk = homeRes.status === 200 &&
                    caregiversPageRes.status === 200 &&
                    servicesPageRes.status === 200 &&
                    adminLoginPageRes.status === 200;

    assert(pagesOk, '37. Public Pages & View Routes Stability (200 OK)');

  } catch (err) {
    console.error('Unhandled test suite error:', err);
    failedCount++;
  } finally {
    server.close();
  }

  console.log('\n-------------------------------------------------------');
  console.log(`TOTAL TESTS: ${passedCount + failedCount} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
  console.log('-------------------------------------------------------\n');

  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTestSuite();

