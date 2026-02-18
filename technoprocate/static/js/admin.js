let adminUser = null;

document.addEventListener('DOMContentLoaded', async () => {
    await requireAdmin();
    wireAdminHandlers();
    await Promise.all([loadAllRentals(), loadAllEquipment()]);
});

async function requireAdmin() {
    const resp = await fetch('/api/user');
    const data = await resp.json();
    if (!data.authenticated || !data.user?.is_admin) {
        window.location.href = '/';
        return;
    }
    adminUser = data.user;
    const nameEl = document.getElementById('adminUserName');
    if (nameEl) nameEl.textContent = adminUser.username;
}

function wireAdminHandlers() {
    const logoutBtn = document.getElementById('adminLogoutBtn');
    logoutBtn?.addEventListener('click', async () => {
        await fetch('/api/logout', { method: 'POST' });
        window.location.href = '/';
    });

    const form = document.getElementById('addEquipmentForm');
    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearMessage('adminEquipMsg');

        const payload = {
            name: document.getElementById('eqName').value.trim(),
            category: document.getElementById('eqCategory').value.trim(),
            price_per_day: Number(document.getElementById('eqPrice').value),
            image_url: document.getElementById('eqImageUrl').value.trim() || null,
            description: document.getElementById('eqDescription').value.trim() || null,
        };

        try {
            const resp = await fetch('/api/admin/equipment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await resp.json();
            if (!resp.ok) {
                showMessage('adminEquipMsg', data.error || 'Ошибка добавления', 'error');
                return;
            }
            showMessage('adminEquipMsg', 'Оборудование добавлено', 'success');
            form.reset();
            await loadAllEquipment();
        } catch {
            showMessage('adminEquipMsg', 'Ошибка соединения с сервером', 'error');
        }
    });
}

async function loadAllEquipment() {
    const tbody = document.getElementById('equipmentTableBody');
    if (!tbody) return;

    try {
        const resp = await fetch('/api/admin/equipment');
        const data = await resp.json();
        if (!resp.ok) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 1rem; color: var(--danger-color);">${data.error || 'Ошибка'}</td></tr>`;
            return;
        }
        if (!data.length) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 1rem; color: var(--text-light);">Пока пусто</td></tr>`;
            return;
        }
        tbody.innerHTML = data.map(eq => `
            <tr>
                <td>${eq.id}</td>
                <td>${escapeHtml(eq.name)}</td>
                <td>${escapeHtml(eq.category || '')}</td>
                <td>${eq.price_per_day}</td>
                <td>${eq.available ? 'Да' : 'Нет'}</td>
            </tr>
        `).join('');
    } catch {
        tbody.innerHTML = `<tr><td colspan="5" style="padding: 1rem; color: var(--danger-color);">Ошибка соединения</td></tr>`;
    }
}

async function loadAllRentals() {
    const tbody = document.getElementById('rentalsTableBody');
    if (!tbody) return;
    clearMessage('adminRentalsMsg');

    try {
        const resp = await fetch('/api/admin/rentals');
        const data = await resp.json();
        if (!resp.ok) {
            tbody.innerHTML = `<tr><td colspan="8" style="padding: 1rem; color: var(--danger-color);">${data.error || 'Ошибка'}</td></tr>`;
            return;
        }
        if (!data.length) {
            tbody.innerHTML = `<tr><td colspan="8" style="padding: 1rem; color: var(--text-light);">Аренд пока нет</td></tr>`;
            return;
        }
        tbody.innerHTML = data.map(r => `
            <tr>
                <td>${r.id}</td>
                <td>${escapeHtml(r.user_username)}<div class="admin-sub">${escapeHtml(r.user_full_name || '')}</div></td>
                <td>${escapeHtml(r.equipment_name)}</td>
                <td>${formatDate(r.start_date)}</td>
                <td>${formatDate(r.end_date)}</td>
                <td><span class="admin-pill ${r.status}">${r.status}</span></td>
                <td>${r.returned ? `Да<div class="admin-sub">${formatDate(r.return_date)}</div>` : 'Нет'}</td>
                <td>${r.total_price}₽</td>
            </tr>
        `).join('');
    } catch {
        showMessage('adminRentalsMsg', 'Ошибка соединения с сервером', 'error');
    }
}

function showMessage(elementId, message, type) {
    const element = document.getElementById(elementId);
    if (!element) return;
    element.textContent = message;
    element.className = `message ${type}`;
}

function clearMessage(elementId) {
    const element = document.getElementById(elementId);
    if (!element) return;
    element.textContent = '';
    element.className = 'message';
}

function formatDate(iso) {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleString('ru-RU');
    } catch {
        return iso;
    }
}

function escapeHtml(s) {
    return String(s ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

