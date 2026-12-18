/**
 * Bandhu Caretaker - Unified Client Application Engine
 */

let currentUser = null;
let socketInstance = null;

// Initialize toast notifications
function showToast(message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
  toast.innerHTML = `<span class="font-bold">${icon}</span> <span>${message}</span>`;

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// Global Logout Handler
async function handleLogout() {
  try {
    const res = await fetch('/api/auth/logout', { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      window.location.href = data.redirectUrl || '/';
    }
  } catch (err) {
    window.location.href = '/';
  }
}

// Format Currency
function formatCurrency(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(amount);
}

// Render dynamic navbar
async function renderNavbar() {
  const navContainer = document.getElementById('main-navbar');
  if (!navContainer) return;

  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();

    if (data.success && data.user) {
      currentUser = data.user;
      setupSocketConnection();
      renderAuthNav(navContainer, data.user);
    } else {
      currentUser = null;
      renderGuestNav(navContainer);
    }
  } catch (err) {
    currentUser = null;
    renderGuestNav(navContainer);
  }
}

function renderGuestNav(container) {
  const currentPath = window.location.pathname;
  container.innerHTML = `
    <header class="sticky top-0 z-50 bg-[#FAF9F5]/95 backdrop-blur-md border-b border-[#E7EAE6]">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 h-16 sm:h-18 flex items-center justify-between">
        <!-- Logo -->
        <a href="/" class="flex items-center gap-2.5 group">
          <div class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#287A57] flex items-center justify-center text-white font-bold text-lg sm:text-xl shadow-sm transition-transform duration-200 group-hover:scale-105">
            B
          </div>
          <div class="flex flex-col">
            <span class="font-extrabold text-lg sm:text-xl tracking-tight text-[#26332D] leading-none">Bandhu</span>
            <span class="text-[10px] sm:text-xs font-semibold text-[#287A57] tracking-wider uppercase">Caretaker</span>
          </div>
        </a>

        <!-- Center Links -->
        <nav class="hidden md:flex items-center gap-6 lg:gap-8 text-sm sm:text-[15px] font-medium text-[#737D76]">
          <a href="/" class="${currentPath === '/' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">Home</a>
          <a href="/caregivers" class="${currentPath === '/caregivers' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">Find Caregivers</a>
          <a href="/services" class="${currentPath === '/services' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">Services</a>
          <a href="/how-it-works" class="${currentPath === '/how-it-works' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">How It Works</a>
          <a href="/about" class="${currentPath === '/about' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">About Us</a>
        </nav>

        <!-- Right Guest Actions -->
        <div class="hidden md:flex items-center gap-3.5">
          <a href="/login" class="text-sm sm:text-[15px] font-semibold text-[#26332D] hover:text-[#287A57] px-3.5 py-2 transition">Login</a>
          <a href="/register-customer" class="btn-primary text-xs sm:text-sm py-2.5 px-5 shadow-sm">Get Started</a>
        </div>

        <!-- Mobile Menu Button -->
        <button id="mobile-menu-btn" class="md:hidden p-2 text-[#26332D] rounded-lg hover:bg-[#EAF4ED] transition">
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"></path>
          </svg>
        </button>
      </div>

      <!-- Mobile Dropdown -->
      <div id="mobile-menu" class="hidden md:hidden bg-white border-b border-[#E7EAE6] px-5 py-5 space-y-3">
        <a href="/" class="block text-sm font-medium text-[#26332D]">Home</a>
        <a href="/caregivers" class="block text-sm font-medium text-[#26332D]">Find Caregivers</a>
        <a href="/services" class="block text-sm font-medium text-[#26332D]">Services</a>
        <a href="/how-it-works" class="block text-sm font-medium text-[#26332D]">How It Works</a>
        <a href="/about" class="block text-sm font-medium text-[#26332D]">About Us</a>
        <div class="pt-3 border-t border-[#E7EAE6] flex flex-col gap-2.5">
          <a href="/login" class="text-center font-semibold text-[#26332D] py-2 border border-[#E7EAE6] rounded-xl text-sm">Login</a>
          <a href="/register-customer" class="text-center btn-primary text-sm">Get Started</a>
        </div>
      </div>
    </header>
  `;

  setupMobileMenuToggle();
}

function renderAuthNav(container, user) {
  const currentPath = window.location.pathname;
  const initials = user.full_name ? user.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : 'U';
  const roleBadge = user.role.charAt(0).toUpperCase() + user.role.slice(1);

  let dashboardUrl = '/customer/dashboard';
  let menuHtml = '';

  if (user.role === 'customer') {
    dashboardUrl = '/customer/dashboard';
    menuHtml = `
      <div class="px-4 py-3 border-b border-[#E7EAE6] bg-[#FAF9F5] rounded-t-2xl">
        <p class="text-sm font-semibold text-[#26332D] truncate">${user.full_name}</p>
        <p class="text-xs text-[#737D76] truncate">${user.email}</p>
        <span class="inline-block mt-1 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider rounded-md bg-[#EAF4ED] text-[#1E5E43]">Customer</span>
      </div>
      <div class="py-2 text-sm text-[#26332D]">
        <a href="/customer/profile" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">My Profile</a>
        <a href="/customer/bookings" class="flex items-center justify-between px-4 py-2 hover:bg-[#FAF9F5] transition">
          <span>My Bookings</span>
        </a>
        <a href="/customer/chats" class="flex items-center justify-between px-4 py-2 hover:bg-[#FAF9F5] transition">
          <span>My Chats</span>
          ${user.unread_messages > 0 ? `<span class="bg-[#287A57] text-white text-[11px] px-2 py-0.5 rounded-full font-bold">${user.unread_messages}</span>` : ''}
        </a>
        <a href="/customer/saved-caregivers" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Saved Caregivers</a>
        <a href="/customer/notifications" class="flex items-center justify-between px-4 py-2 hover:bg-[#FAF9F5] transition">
          <span>Notifications</span>
          ${user.unread_notifications > 0 ? `<span class="bg-amber-500 text-white text-[11px] px-2 py-0.5 rounded-full font-bold">${user.unread_notifications}</span>` : ''}
        </a>
        <a href="/customer/payments" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Payments</a>
        <a href="/customer/profile" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Account Settings</a>
        <a href="mailto:support@bandhu.com" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Help & Support</a>
      </div>
      <div class="border-t border-[#E7EAE6] py-1">
        <button onclick="handleLogout()" class="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 font-medium transition">Logout</button>
      </div>
    `;
  } else if (user.role === 'caregiver') {
    dashboardUrl = '/caregiver/dashboard';
    menuHtml = `
      <div class="px-4 py-3 border-b border-[#E7EAE6] bg-[#FAF9F5] rounded-t-2xl">
        <p class="text-sm font-semibold text-[#26332D] truncate">${user.full_name}</p>
        <p class="text-xs text-[#737D76] truncate">${user.email}</p>
        <span class="inline-block mt-1 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider rounded-md bg-[#EAF4ED] text-[#1E5E43]">Caregiver</span>
      </div>
      <div class="py-2 text-sm text-[#26332D]">
        <a href="/caregiver/profile" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">My Profile</a>
        <a href="/caregiver/requests" class="flex items-center justify-between px-4 py-2 hover:bg-[#FAF9F5] transition">
          <span>Booking Requests</span>
        </a>
        <a href="/caregiver/bookings" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">My Bookings</a>
        <a href="/caregiver/chats" class="flex items-center justify-between px-4 py-2 hover:bg-[#FAF9F5] transition">
          <span>My Chats</span>
          ${user.unread_messages > 0 ? `<span class="bg-[#287A57] text-white text-[11px] px-2 py-0.5 rounded-full font-bold">${user.unread_messages}</span>` : ''}
        </a>
        <a href="/caregiver/availability" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Availability</a>
        <a href="/caregiver/notifications" class="flex items-center justify-between px-4 py-2 hover:bg-[#FAF9F5] transition">
          <span>Notifications</span>
          ${user.unread_notifications > 0 ? `<span class="bg-amber-500 text-white text-[11px] px-2 py-0.5 rounded-full font-bold">${user.unread_notifications}</span>` : ''}
        </a>
        <a href="/caregiver/payments" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Earnings & Payments</a>
        <a href="/caregiver/profile" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Account Settings</a>
        <a href="mailto:support@bandhu.com" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Help & Support</a>
      </div>
      <div class="border-t border-[#E7EAE6] py-1">
        <button onclick="handleLogout()" class="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 font-medium transition">Logout</button>
      </div>
    `;
  } else if (user.role === 'admin') {
    dashboardUrl = '/admin/dashboard';
    menuHtml = `
      <div class="px-4 py-3 border-b border-[#E7EAE6] bg-[#1E293B] text-white rounded-t-2xl">
        <p class="text-sm font-semibold truncate">${user.full_name}</p>
        <p class="text-xs text-slate-400 truncate">${user.email}</p>
        <span class="inline-block mt-1 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider rounded-md bg-amber-500/20 text-amber-400">System Admin</span>
      </div>
      <div class="py-2 text-sm text-[#26332D]">
        <a href="/admin/dashboard" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] font-semibold text-[#1E5E43] transition">Command Center</a>
        <a href="/admin/caregivers" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Caregiver Verification</a>
        <a href="/admin/users" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">User Management</a>
        <a href="/admin/bookings" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Booking Oversight</a>
        <a href="/admin/reviews" class="flex items-center px-4 py-2 hover:bg-[#FAF9F5] transition">Review Moderation</a>
      </div>
      <div class="border-t border-[#E7EAE6] py-1">
        <button onclick="handleLogout()" class="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 font-medium transition">Logout</button>
      </div>
    `;
  }

  container.innerHTML = `
    <header class="sticky top-0 z-50 bg-[#FAF9F5]/95 backdrop-blur-md border-b border-[#E7EAE6]">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 h-16 sm:h-18 flex items-center justify-between">
        <!-- Logo -->
        <a href="/" class="flex items-center gap-2.5 group">
          <div class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#287A57] flex items-center justify-center text-white font-bold text-lg sm:text-xl shadow-sm transition-transform duration-200 group-hover:scale-105">
            B
          </div>
          <div class="flex flex-col">
            <span class="font-extrabold text-lg sm:text-xl tracking-tight text-[#26332D] leading-none">Bandhu</span>
            <span class="text-[10px] sm:text-xs font-semibold text-[#287A57] tracking-wider uppercase">Caretaker</span>
          </div>
        </a>

        <!-- Center Links -->
        <nav class="hidden md:flex items-center gap-6 lg:gap-8 text-sm sm:text-[15px] font-medium text-[#737D76]">
          <a href="/" class="${currentPath === '/' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">Home</a>
          <a href="/caregivers" class="${currentPath === '/caregivers' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">Find Caregivers</a>
          <a href="/services" class="${currentPath === '/services' ? 'text-[#287A57] font-semibold' : 'hover:text-[#26332D]'} transition">Services</a>
          <a href="${dashboardUrl}" class="text-[#287A57] font-semibold flex items-center gap-1.5 transition">
            <span>Dashboard</span>
            <span class="w-2 h-2 rounded-full bg-[#287A57]"></span>
          </a>
        </nav>

        <!-- Right User Dropdown Area -->
        <div class="flex items-center gap-3">
          <!-- Notification Bell -->
          <a href="${user.role === 'caregiver' ? '/caregiver/notifications' : '/customer/notifications'}" class="relative p-2 rounded-full hover:bg-[#EAF4ED] text-[#26332D] transition">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"></path>
            </svg>
            ${user.unread_notifications > 0 ? `
              <span id="nav-notif-badge" class="absolute top-1 right-1 w-4 h-4 bg-amber-500 text-white rounded-full text-[10px] flex items-center justify-center font-bold">
                ${user.unread_notifications}
              </span>
            ` : ''}
          </a>

          <!-- Profile Trigger -->
          <div class="relative">
            <button id="profile-dropdown-btn" class="flex items-center gap-2 p-0.5 rounded-full hover:ring-2 hover:ring-[#287A57]/30 transition focus:outline-none">
              ${user.profile_photo ? `
                <img src="${user.profile_photo}" alt="${user.full_name}" class="w-9 h-9 rounded-full object-cover border border-[#E7EAE6]">
              ` : `
                <div class="w-9 h-9 rounded-full bg-[#287A57] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                  ${initials}
                </div>
              `}
              <svg class="w-3.5 h-3.5 text-[#737D76] hidden sm:block" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
              </svg>
            </button>

            <!-- Dropdown Panel -->
            <div id="profile-dropdown-panel" class="hidden absolute right-0 mt-2.5 w-60 bg-white rounded-2xl shadow-xl border border-[#E7EAE6] py-1 z-50 transform origin-top-right transition-all">
              ${menuHtml}
            </div>
          </div>
        </div>
      </div>
    </header>
  `;

  setupProfileDropdown();
}

function setupProfileDropdown() {
  const btn = document.getElementById('profile-dropdown-btn');
  const panel = document.getElementById('profile-dropdown-panel');
  if (!btn || !panel) return;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!panel.contains(e.target) && !btn.contains(e.target)) {
      panel.classList.add('hidden');
    }
  });
}

function setupMobileMenuToggle() {
  const btn = document.getElementById('mobile-menu-btn');
  const menu = document.getElementById('mobile-menu');
  if (!btn || !menu) return;

  btn.addEventListener('click', () => {
    menu.classList.toggle('hidden');
  });
}

// Socket.io Real-time connection
function setupSocketConnection() {
  if (typeof io === 'undefined' || socketInstance) return;

  try {
    socketInstance = io();

    socketInstance.on('new_notification', (notif) => {
      showToast(notif.message, 'info');
      // Update badge
      const badge = document.getElementById('nav-notif-badge');
      if (badge) {
        let count = parseInt(badge.textContent, 10) || 0;
        badge.textContent = count + 1;
      }
    });

    socketInstance.on('new_message', (msg) => {
      if (window.location.pathname.includes('/chats')) {
        // Chat page handler will append message
      } else {
        showToast(`New message from ${msg.sender_name}`, 'info');
      }
    });
  } catch (err) {
    console.warn('Socket initialization note:', err);
  }
}

// Global initialization
document.addEventListener('DOMContentLoaded', () => {
  renderNavbar();
});

