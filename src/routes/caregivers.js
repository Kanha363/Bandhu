const express = require('express');
const router = express.Router();
const db = require('../config/db');

// 1. Featured Caregivers for Homepage (Max 4, Approved, Active, Prioritize Available)
router.get('/featured', (req, res) => {
  try {
    const caregivers = db.prepare(`
      SELECT 
        c.id,
        c.user_id,
        u.full_name,
        u.profile_photo,
        c.service_category,
        c.bio,
        c.experience_years,
        c.qualification,
        c.city,
        c.state,
        c.hourly_rate,
        c.daily_rate,
        c.availability_status,
        c.availability_days,
        c.availability_timings,
        c.verification_status,
        COALESCE(AVG(r.rating), 0) as average_rating,
        COUNT(r.id) as review_count
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      LEFT JOIN reviews r ON c.id = r.caregiver_id AND r.status = 'visible'
      WHERE c.verification_status = 'Approved' 
        AND u.account_status = 'active'
        AND LENGTH(c.bio) > 10
      GROUP BY c.id
      ORDER BY 
        CASE WHEN c.availability_status = 'available' THEN 1 ELSE 2 END,
        average_rating DESC,
        c.experience_years DESC
      LIMIT 4
    `).all();

    return res.json({ success: true, data: caregivers });
  } catch (err) {
    console.error('Error fetching featured caregivers:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch featured caregivers.' });
  }
});

// 2. Discover Caregivers with Filters & Sorting
router.get('/', (req, res) => {
  try {
    const {
      search,
      category,
      min_exp,
      availability,
      max_price,
      sort_by = 'recommended',
      page = 1,
      limit = 12
    } = req.query;

    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const conditions = ["c.verification_status = 'Approved'", "u.account_status = 'active'"];
    const params = [];

    if (search && search.trim()) {
      conditions.push("(u.full_name LIKE ? OR c.qualification LIKE ? OR c.city LIKE ? OR c.bio LIKE ?)");
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    if (category && category.trim() && category !== 'All') {
      conditions.push("c.service_category = ?");
      params.push(category.trim());
    }

    if (min_exp && !isNaN(min_exp)) {
      conditions.push("c.experience_years >= ?");
      params.push(parseInt(min_exp, 10));
    }

    if (availability && availability.trim() && availability !== 'All') {
      conditions.push("c.availability_status = ?");
      params.push(availability.trim());
    }

    if (max_price && !isNaN(max_price)) {
      conditions.push("c.hourly_rate <= ?");
      params.push(parseFloat(max_price));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    let orderBy = 'CASE WHEN c.availability_status = \'available\' THEN 1 ELSE 2 END, average_rating DESC';
    if (sort_by === 'experience') {
      orderBy = 'c.experience_years DESC';
    } else if (sort_by === 'price_asc') {
      orderBy = 'c.hourly_rate ASC';
    } else if (sort_by === 'price_desc') {
      orderBy = 'c.hourly_rate DESC';
    } else if (sort_by === 'rating') {
      orderBy = 'average_rating DESC, review_count DESC';
    }

    const query = `
      SELECT 
        c.id,
        c.user_id,
        u.full_name,
        u.profile_photo,
        c.service_category,
        c.bio,
        c.experience_years,
        c.qualification,
        c.city,
        c.state,
        c.hourly_rate,
        c.daily_rate,
        c.availability_status,
        c.availability_days,
        c.availability_timings,
        c.verification_status,
        COALESCE(AVG(r.rating), 0) as average_rating,
        COUNT(r.id) as review_count
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      LEFT JOIN reviews r ON c.id = r.caregiver_id AND r.status = 'visible'
      ${whereClause}
      GROUP BY c.id
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
    `;

    const countQuery = `
      SELECT COUNT(DISTINCT c.id) as total
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      ${whereClause}
    `;

    const caregivers = db.prepare(query).all(...params, parseInt(limit, 10), offset);
    const countResult = db.prepare(countQuery).get(...params);

    return res.json({
      success: true,
      data: caregivers,
      pagination: {
        total: countResult ? countResult.total : 0,
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        totalPages: Math.ceil((countResult ? countResult.total : 0) / parseInt(limit, 10))
      }
    });
  } catch (err) {
    console.error('Error in caregiver discovery:', err);
    return res.status(500).json({ success: false, message: 'Failed to search caregivers.' });
  }
});

// 3. Individual Caregiver Profile Details
router.get('/:id', (req, res) => {
  try {
    const caregiverId = parseInt(req.params.id, 10);
    if (isNaN(caregiverId)) {
      return res.status(400).json({ success: false, message: 'Invalid caregiver identifier.' });
    }

    const caregiver = db.prepare(`
      SELECT 
        c.id,
        c.user_id,
        u.full_name,
        u.profile_photo,
        c.service_category,
        c.bio,
        c.experience_years,
        c.qualification,
        c.address,
        c.city,
        c.state,
        c.hourly_rate,
        c.daily_rate,
        c.availability_status,
        c.availability_days,
        c.availability_timings,
        c.verification_status,
        c.created_at,
        COALESCE(AVG(r.rating), 0) as average_rating,
        COUNT(r.id) as review_count
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      LEFT JOIN reviews r ON c.id = r.caregiver_id AND r.status = 'visible'
      WHERE c.id = ? AND u.account_status = 'active'
      GROUP BY c.id
    `).get(caregiverId);

    if (!caregiver) {
      return res.status(404).json({ success: false, message: 'Caregiver profile not found or unavailable.' });
    }

    // Only allow public viewing if approved (or if requesting user is the caregiver themselves or admin)
    // For general public endpoint, we return reviews:
    const reviews = db.prepare(`
      SELECT 
        r.id,
        r.rating,
        r.review_text,
        r.created_at,
        u.full_name as customer_name,
        u.profile_photo as customer_photo
      FROM reviews r
      JOIN users u ON r.customer_id = u.id
      WHERE r.caregiver_id = ? AND r.status = 'visible'
      ORDER BY r.created_at DESC
    `).all(caregiverId);

    return res.json({
      success: true,
      data: {
        ...caregiver,
        reviews
      }
    });
  } catch (err) {
    console.error('Error fetching caregiver profile:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve caregiver profile.' });
  }
});

module.exports = router;
