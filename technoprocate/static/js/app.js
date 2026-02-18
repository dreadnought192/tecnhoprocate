// Глобальное состояние
let currentUser = null;
let equipmentList = [];
let categories = [];
let searchDebounceTimer = null;

// Проверка авторизации при загрузке
document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    loadEquipment();
    loadCategories();
    setupEventListeners();
    
    // Устанавливаем минимальную дату начала аренды на сегодня
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('rentalStartDate').setAttribute('min', today);
    document.getElementById('rentalEndDate').setAttribute('min', today);
});

// Проверка авторизации
async function checkAuth() {
    try {
        const response = await fetch('/api/user');
        const data = await response.json();
        
        if (data.authenticated) {
            currentUser = data.user;
            updateUserUI();
        } else {
            currentUser = null;
            updateUserUI();
        }
    } catch (error) {
        console.error('Ошибка проверки авторизации:', error);
    }
}

// Обновление UI пользователя
function updateUserUI() {
    const userNameSpan = document.getElementById('userName');
    const loginBtn = document.getElementById('loginBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const adminBtn = document.getElementById('adminBtn');
    
    if (currentUser) {
        userNameSpan.textContent = currentUser.username;
        loginBtn.style.display = 'none';
        logoutBtn.style.display = 'inline-block';
        if (adminBtn) {
            adminBtn.style.display = currentUser.is_admin ? 'inline-block' : 'none';
        }
    } else {
        userNameSpan.textContent = 'Гость';
        loginBtn.style.display = 'inline-block';
        logoutBtn.style.display = 'none';
        if (adminBtn) {
            adminBtn.style.display = 'none';
        }
    }
}

// Загрузка оборудования
async function loadEquipment() {
    try {
        const response = await fetch('/api/equipment');
        equipmentList = await response.json();
        renderEquipment();
    } catch (error) {
        console.error('Ошибка загрузки оборудования:', error);
    }
}

function buildEquipmentUrlFromFilters() {
    const category = document.getElementById('categoryFilter')?.value || '';
    const availableOnly = document.getElementById('availableOnly')?.checked || false;
    const q = (document.getElementById('searchInput')?.value || '').trim();
    const priceMin = (document.getElementById('priceMin')?.value || '').trim();
    const priceMax = (document.getElementById('priceMax')?.value || '').trim();

    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (availableOnly) params.set('available_only', 'true');
    if (q) params.set('q', q);
    if (priceMin) params.set('price_min', priceMin);
    if (priceMax) params.set('price_max', priceMax);

    const qs = params.toString();
    return qs ? `/api/equipment?${qs}` : '/api/equipment';
}

async function applyFiltersNow() {
    try {
        const url = buildEquipmentUrlFromFilters();
        const response = await fetch(url);
        const data = await response.json();
        if (!response.ok) {
            console.error('Ошибка фильтрации:', data);
            return;
        }
        equipmentList = data;
        renderEquipment();
    } catch (error) {
        console.error('Ошибка фильтрации:', error);
    }
}

function resetFilters() {
    const searchInput = document.getElementById('searchInput');
    const categoryFilter = document.getElementById('categoryFilter');
    const availableOnly = document.getElementById('availableOnly');
    const priceMin = document.getElementById('priceMin');
    const priceMax = document.getElementById('priceMax');

    if (searchInput) searchInput.value = '';
    if (categoryFilter) categoryFilter.value = '';
    if (availableOnly) availableOnly.checked = false;
    if (priceMin) priceMin.value = '';
    if (priceMax) priceMax.value = '';

    applyFiltersNow();
}

// Загрузка категорий
async function loadCategories() {
    try {
        const response = await fetch('/api/categories');
        categories = await response.json();
        const categoryFilter = document.getElementById('categoryFilter');
        categories.forEach(cat => {
            const option = document.createElement('option');
            option.value = cat;
            option.textContent = cat;
            categoryFilter.appendChild(option);
        });
    } catch (error) {
        console.error('Ошибка загрузки категорий:', error);
    }
}

// Отрисовка оборудования
function renderEquipment() {
    const grid = document.getElementById('equipmentGrid');
    grid.innerHTML = '';
    
    if (equipmentList.length === 0) {
        grid.innerHTML = '<p style="grid-column: 1/-1; text-align: center; padding: 2rem;">Оборудование не найдено</p>';
        return;
    }
    
    equipmentList.forEach(equipment => {
        const card = document.createElement('div');
        card.className = 'equipment-card';
        const imgSrc = (equipment.image_url || '').trim();
        const showImage = Boolean(imgSrc);
        card.innerHTML = `
            <img src="${showImage ? imgSrc : ''}" 
                 alt="${equipment.name}" 
                 class="equipment-image"
                 style="${showImage ? '' : 'display:none;'}"
                 onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
            <div class="equipment-image-fallback" style="${showImage ? 'display:none;' : 'display:flex;'}">Нет фото</div>
            <div class="equipment-info">
                <div class="equipment-category">${equipment.category || 'Без категории'}</div>
                <h3 class="equipment-name">${equipment.name}</h3>
                <p class="equipment-description">${equipment.description || ''}</p>
                <div class="equipment-footer">
                    <div class="equipment-price">
                        ${equipment.price_per_day}₽
                        <span>/день</span>
                    </div>
                    <span class="equipment-status ${equipment.available ? 'status-available' : 'status-unavailable'}">
                        ${equipment.available ? 'Доступно' : 'Недоступно'}
                    </span>
                </div>
            </div>
        `;
        
        card.addEventListener('click', () => {
            if (!currentUser) {
                showAuthModal();
                return;
            }
            showEquipmentDetails(equipment);
        });
        
        grid.appendChild(card);
    });
}

// Показать детали оборудования
async function showEquipmentDetails(equipment) {
    const modal = document.getElementById('equipmentModal');
    const details = document.getElementById('equipmentDetails');
    
    const imgSrc = (equipment.image_url || '').trim();
    const showImage = Boolean(imgSrc);
    details.innerHTML = `
        <img src="${showImage ? imgSrc : ''}" 
             alt="${equipment.name}" 
             style="width: 100%; height: 300px; object-fit: cover; border-radius: 0.5rem; margin-bottom: 1rem; ${showImage ? '' : 'display:none;'}"
             onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
        <div class="equipment-image-fallback equipment-image-fallback--detail" style="height: 300px; margin-bottom: 1rem; ${showImage ? 'display:none;' : 'display:flex;'}">Нет фото</div>
        <div class="equipment-category">${equipment.category || 'Без категории'}</div>
        <h2 style="margin-bottom: 1rem;">${equipment.name}</h2>
        <p style="margin-bottom: 1.5rem; color: var(--text-light);">${equipment.description || 'Описание отсутствует'}</p>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem;">
            <div class="equipment-price">${equipment.price_per_day}₽ <span>/день</span></div>
            <span class="equipment-status ${equipment.available ? 'status-available' : 'status-unavailable'}">
                ${equipment.available ? 'Доступно' : 'Недоступно'}
            </span>
        </div>
        ${equipment.available ? `<button class="btn-primary" style="width: 100%;" onclick="openRentalModal(${equipment.id})">Арендовать</button>` : ''}
    `;
    
    modal.classList.add('active');
}

// Открыть модальное окно аренды
async function openRentalModal(equipmentId) {
    if (!currentUser) {
        showAuthModal();
        return;
    }
    
    const equipment = equipmentList.find(eq => eq.id === equipmentId);
    if (!equipment) return;
    
    const modal = document.getElementById('rentalModal');
    document.getElementById('rentalEquipmentId').value = equipmentId;
    document.getElementById('rentalEquipmentName').value = equipment.name;
    
    // Сброс дат
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('rentalStartDate').value = today;
    document.getElementById('rentalEndDate').value = '';
    document.getElementById('rentalPrice').value = '';
    
    document.getElementById('equipmentModal').classList.remove('active');
    modal.classList.add('active');
    
    // Обновление цены при изменении дат
    document.getElementById('rentalStartDate').addEventListener('change', updateRentalPrice);
    document.getElementById('rentalEndDate').addEventListener('change', updateRentalPrice);
}

// Обновление цены аренды
function updateRentalPrice() {
    const startDate = document.getElementById('rentalStartDate').value;
    const endDate = document.getElementById('rentalEndDate').value;
    const equipmentId = parseInt(document.getElementById('rentalEquipmentId').value);
    
    if (startDate && endDate && equipmentId) {
        const equipment = equipmentList.find(eq => eq.id === equipmentId);
        if (equipment) {
            const start = new Date(startDate);
            const end = new Date(endDate);
            
            if (end > start) {
                const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
                const totalPrice = equipment.price_per_day * days;
                document.getElementById('rentalPrice').value = `${totalPrice}₽ (${days} ${days === 1 ? 'день' : days < 5 ? 'дня' : 'дней'})`;
            } else {
                document.getElementById('rentalPrice').value = '';
            }
        }
    }
}

// Показать модальное окно авторизации
function showAuthModal() {
    const modal = document.getElementById('authModal');
    modal.classList.add('active');
}

// Настройка обработчиков событий
function setupEventListeners() {
    // Модальные окна - закрытие
    document.querySelectorAll('.close').forEach(closeBtn => {
        closeBtn.addEventListener('click', (e) => {
            e.target.closest('.modal').classList.remove('active');
            clearMessages();
        });
    });
    
    // Закрытие модальных окон при клике вне их
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.classList.remove('active');
                clearMessages();
            }
        });
    });
    
    // Вкладки авторизации
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            btn.classList.add('active');
            document.getElementById(`${tab}Tab`).classList.add('active');
            clearMessages();
        });
    });
    
    // Форма входа
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('loginUsername').value;
        const password = document.getElementById('loginPassword').value;
        
        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            
            const data = await response.json();
            
            if (response.ok) {
                showMessage('authMessage', 'Вход выполнен успешно!', 'success');
                setTimeout(() => {
                    document.getElementById('authModal').classList.remove('active');
                    checkAuth();
                    document.getElementById('loginForm').reset();
                }, 1000);
            } else {
                showMessage('authMessage', data.error || 'Ошибка входа', 'error');
            }
        } catch (error) {
            showMessage('authMessage', 'Ошибка соединения с сервером', 'error');
        }
    });
    
    // Форма регистрации
    document.getElementById('registerForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = {
            username: document.getElementById('registerUsername').value,
            email: document.getElementById('registerEmail').value,
            full_name: document.getElementById('registerFullName').value,
            phone: document.getElementById('registerPhone').value,
            password: document.getElementById('registerPassword').value
        };
        
        try {
            const response = await fetch('/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            
            const result = await response.json();
            
            if (response.ok) {
                showMessage('authMessage', 'Регистрация успешна!', 'success');
                setTimeout(() => {
                    document.getElementById('authModal').classList.remove('active');
                    checkAuth();
                    document.getElementById('registerForm').reset();
                }, 1000);
            } else {
                showMessage('authMessage', result.error || 'Ошибка регистрации', 'error');
            }
        } catch (error) {
            showMessage('authMessage', 'Ошибка соединения с сервером', 'error');
        }
    });
    
    // Форма аренды
    document.getElementById('rentalForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (!currentUser) {
            showAuthModal();
            return;
        }
        
        const equipmentId = parseInt(document.getElementById('rentalEquipmentId').value);
        const startDate = document.getElementById('rentalStartDate').value;
        const endDate = document.getElementById('rentalEndDate').value;
        
        try {
            const response = await fetch('/api/rentals', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    equipment_id: equipmentId,
                    start_date: startDate + 'T00:00:00',
                    end_date: endDate + 'T23:59:59'
                })
            });
            
            const data = await response.json();
            
            if (response.ok) {
                showMessage('rentalMessage', `Аренда оформлена! Стоимость: ${data.total_price}₽`, 'success');
                setTimeout(() => {
                    document.getElementById('rentalModal').classList.remove('active');
                    loadEquipment();
                    document.getElementById('rentalForm').reset();
                }, 2000);
            } else {
                if (data.auth_required) {
                    showAuthModal();
                    document.getElementById('rentalModal').classList.remove('active');
                } else {
                    showMessage('rentalMessage', data.error || 'Ошибка оформления аренды', 'error');
                }
            }
        } catch (error) {
            showMessage('rentalMessage', 'Ошибка соединения с сервером', 'error');
        }
    });
    
    // Кнопка входа
    document.getElementById('loginBtn').addEventListener('click', showAuthModal);

    // Админ-панель
    const adminBtn = document.getElementById('adminBtn');
    if (adminBtn) {
        adminBtn.addEventListener('click', () => {
            if (!currentUser) {
                showAuthModal();
                return;
            }
            if (!currentUser.is_admin) {
                alert('Доступ запрещён');
                return;
            }
            window.location.href = '/admin';
        });
    }
    
    // Кнопка выхода
    document.getElementById('logoutBtn').addEventListener('click', async () => {
        try {
            await fetch('/api/logout', { method: 'POST' });
            currentUser = null;
            updateUserUI();
        } catch (error) {
            console.error('Ошибка выхода:', error);
        }
    });
    
    // Фильтры
    document.getElementById('filterBtn').addEventListener('click', () => {
        const panel = document.getElementById('filtersPanel');
        panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    });
    
    document.getElementById('applyFilters').addEventListener('click', async () => {
        applyFiltersNow();
    });

    document.getElementById('resetFilters')?.addEventListener('click', resetFilters);

    // Поиск: автосрабатывание через 4 секунды после ввода
    document.getElementById('searchInput')?.addEventListener('input', () => {
        if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => {
            applyFiltersNow();
        }, 1200);
    });

    // Тип/цены/доступность: применяем сразу по изменению
    document.getElementById('categoryFilter')?.addEventListener('change', applyFiltersNow);
    document.getElementById('availableOnly')?.addEventListener('change', applyFiltersNow);
    document.getElementById('priceMin')?.addEventListener('change', applyFiltersNow);
    document.getElementById('priceMax')?.addEventListener('change', applyFiltersNow);
    
    // Перехват всех кнопок для проверки авторизации
    document.addEventListener('click', async (e) => {
        const clickedButton = e.target.closest('button');
        const clickedEquipmentCard = e.target.closest('.equipment-card');

        // Реагируем на любую кнопку и на клики по карточкам оборудования
        if (!clickedButton && !clickedEquipmentCard) return;

        // Не мешаем работе модалки авторизации/регистрации и кнопке "Войти"
        if (e.target.closest('#authModal')) return;
        if (clickedButton && clickedButton.id === 'loginBtn') return;
        if (clickedButton && (clickedButton.id === 'filterBtn' || clickedButton.id === 'applyFilters' || clickedButton.id === 'resetFilters')) return;

        // Проверяем авторизацию
        if (!currentUser) {
            e.preventDefault();
            e.stopPropagation();
            showAuthModal();
        }
    });
}

// Показать сообщение
function showMessage(elementId, message, type) {
    const element = document.getElementById(elementId);
    element.textContent = message;
    element.className = `message ${type}`;
    setTimeout(() => {
        element.className = 'message';
    }, 5000);
}

// Очистить сообщения
function clearMessages() {
    document.querySelectorAll('.message').forEach(msg => {
        msg.className = 'message';
        msg.textContent = '';
    });
}

// Загрузка моих аренд
async function loadMyRentals() {
    if (!currentUser) {
        showAuthModal();
        return;
    }
    
    try {
        const response = await fetch('/api/rentals');
        if (response.status === 401) {
            showAuthModal();
            return;
        }
        
        const rentals = await response.json();
        const list = document.getElementById('rentalsList');
        
        if (rentals.length === 0) {
            list.innerHTML = '<p style="text-align: center; padding: 2rem; color: var(--text-light);">У вас нет активных аренд</p>';
            return;
        }
        
        list.innerHTML = rentals.map(rental => `
            <div class="rental-item">
                <h3>${rental.equipment_name}</h3>
                <p><strong>Начало:</strong> ${new Date(rental.start_date).toLocaleDateString('ru-RU')}</p>
                <p><strong>Окончание:</strong> ${new Date(rental.end_date).toLocaleDateString('ru-RU')}</p>
                <p><strong>Стоимость:</strong> ${rental.total_price}₽</p>
                <span class="rental-status ${rental.status}">${rental.status === 'active' ? 'Активна' : 'Завершена'}</span>
                ${rental.status === 'active' && !rental.has_return ? `
                    <div class="return-form">
                        <h4>Оформить возврат:</h4>
                        <textarea id="notes_${rental.id}" placeholder="Примечания (необязательно)" style="margin-top: 0.5rem; min-height: 60px;"></textarea>
                        <button class="btn-primary" style="margin-top: 0.5rem; width: 100%;" onclick="submitReturn(${rental.id})">Оформить возврат</button>
                    </div>
                ` : ''}
            </div>
        `).join('');
        
        document.getElementById('myRentalsModal').classList.add('active');
    } catch (error) {
        console.error('Ошибка загрузки аренд:', error);
    }
}

// Оформить возврат
async function submitReturn(rentalId) {
    if (!currentUser) {
        showAuthModal();
        return;
    }
    
    const notes = document.getElementById(`notes_${rentalId}`).value;
    
    try {
        const response = await fetch('/api/returns', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                rental_id: rentalId,
                notes
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            alert('Возврат успешно оформлен!');
            loadMyRentals();
            loadEquipment();
        } else {
            if (data.auth_required) {
                showAuthModal();
            } else {
                alert(data.error || 'Ошибка оформления возврата');
            }
        }
    } catch (error) {
        alert('Ошибка соединения с сервером');
    }
}

// Добавляем кнопку "Мои аренды" в навигацию
document.addEventListener('DOMContentLoaded', () => {
    const userMenu = document.getElementById('userMenu');
    const myRentalsBtn = document.createElement('button');
    myRentalsBtn.className = 'btn-secondary';
    myRentalsBtn.textContent = 'Мои аренды';
    myRentalsBtn.id = 'myRentalsBtn';
    myRentalsBtn.style.display = 'none';
    myRentalsBtn.addEventListener('click', loadMyRentals);
    
    const logoutBtn = document.getElementById('logoutBtn');
    logoutBtn.parentNode.insertBefore(myRentalsBtn, logoutBtn);
    
    // Обновляем функцию updateUserUI
    const originalUpdateUserUI = updateUserUI;
    updateUserUI = function() {
        originalUpdateUserUI();
        if (currentUser) {
            document.getElementById('myRentalsBtn').style.display = 'inline-block';
        } else {
            document.getElementById('myRentalsBtn').style.display = 'none';
        }
    };
    
    // Вызываем обновленную функцию
    checkAuth();
});
