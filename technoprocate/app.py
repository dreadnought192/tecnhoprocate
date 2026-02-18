from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime, timedelta
from functools import wraps
import os
import psycopg


# Конфигурация подключения к базе данных
DB_NAME = os.environ.get('DB_NAME', 'technoprocate')
DB_USER = os.environ.get('DB_USER', 'postgres')
DB_PASSWORD = os.environ.get('DB_PASSWORD', '1')  # пароль из pgAdmin
DB_HOST = os.environ.get('DB_HOST', 'localhost')
DB_PORT = os.environ.get('DB_PORT', '5432')
ADMIN_USERNAME = os.environ.get('ADMIN_USERNAME', 'admin')
ADMIN_PASSWORD = os.environ.get('ADMIN_PASSWORD', '1')


def ensure_database():
    """
    Проверяет наличие базы данных DB_NAME и создаёт её, если её нет.
    Подключается к системной БД postgres.
    """
    try:
        conn = psycopg.connect(
            host=DB_HOST,
            port=DB_PORT,
            dbname="postgres",
            user=DB_USER,
            password=DB_PASSWORD,
            autocommit=True,
        )
    except Exception as e:
        # Если не удалось подключиться к серверу — просто выводим сообщение.
        # Это значит, что PostgreSQL не запущен.
        print("Не удалось подключиться к PostgreSQL:", e)
        return

    try:
        with conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (DB_NAME,))
            exists = cur.fetchone()
            if not exists:
                cur.execute(f'CREATE DATABASE "{DB_NAME}"')
                print(f'База данных "{DB_NAME}" создана.')
    finally:
        conn.close()


def ensure_schema():
    """
    Мини-миграции без Alembic (чтобы проект запускался на уже созданной БД).
    Сейчас нам нужно поле is_admin в users.
    """
    try:
        conn = psycopg.connect(
            host=DB_HOST,
            port=DB_PORT,
            dbname=DB_NAME,
            user=DB_USER,
            password=DB_PASSWORD,
            autocommit=True,
        )
    except Exception as e:
        print("Не удалось подключиться к PostgreSQL для миграций:", e)
        return

    try:
        with conn.cursor() as cur:
            # users может ещё не существовать — тогда create_all его создаст.
            cur.execute(
                """
                DO $$
                BEGIN
                  IF EXISTS (
                    SELECT 1
                    FROM information_schema.tables
                    WHERE table_schema = 'public' AND table_name = 'users'
                  ) THEN
                    ALTER TABLE users
                      ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
                  END IF;
                END $$;
                """
            )
    finally:
        conn.close()


ensure_database()
ensure_schema()


app = Flask(__name__)
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'dev-secret-key-change-in-production')
app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get(
    'DATABASE_URL',
    f'postgresql+psycopg://{DB_USER}:{DB_PASSWORD}@{DB_HOST}:{DB_PORT}/{DB_NAME}',
)
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False

db = SQLAlchemy(app)


# Модели базы данных
class User(db.Model):
    __tablename__ = 'users'
    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(80), unique=True, nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    full_name = db.Column(db.String(200), nullable=False)
    phone = db.Column(db.String(20))
    is_admin = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    
    rentals = db.relationship('Rental', backref='user', lazy=True)


class Equipment(db.Model):
    __tablename__ = 'equipment'
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text)
    category = db.Column(db.String(100))
    price_per_day = db.Column(db.Numeric(10, 2), nullable=False)
    available = db.Column(db.Boolean, default=True)
    image_url = db.Column(db.String(500))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    
    rentals = db.relationship('Rental', backref='equipment', lazy=True)


class Rental(db.Model):
    __tablename__ = 'rentals'
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id'), nullable=False)
    equipment_id = db.Column(db.Integer, db.ForeignKey('equipment.id'), nullable=False)
    start_date = db.Column(db.DateTime, nullable=False)
    end_date = db.Column(db.DateTime, nullable=False)
    total_price = db.Column(db.Numeric(10, 2), nullable=False)
    status = db.Column(db.String(20), default='active')  # active, completed, cancelled
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    
    return_record = db.relationship('Return', backref='rental', uselist=False)


class Return(db.Model):
    __tablename__ = 'returns'
    id = db.Column(db.Integer, primary_key=True)
    rental_id = db.Column(db.Integer, db.ForeignKey('rentals.id'), nullable=False, unique=True)
    return_date = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    condition = db.Column(db.String(100))  # excellent, good, damaged
    notes = db.Column(db.Text)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


# Декоратор для проверки авторизации
def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'error': 'Требуется авторизация', 'auth_required': True}), 401
        return f(*args, **kwargs)
    return decorated_function


def admin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            return jsonify({'error': 'Требуется авторизация', 'auth_required': True}), 401
        user = User.query.get(session['user_id'])
        if not user or not user.is_admin:
            return jsonify({'error': 'Доступ запрещён'}), 403
        return f(*args, **kwargs)
    return decorated_function


# Маршруты
@app.route('/')
def index():
    return render_template('index.html')


@app.route('/admin')
def admin_page():
    if 'user_id' not in session:
        return redirect(url_for('index'))
    user = User.query.get(session['user_id'])
    if not user or not user.is_admin:
        return redirect(url_for('index'))
    return render_template('admin.html')


@app.route('/api/register', methods=['POST'])
def register():
    data = request.json
    username = data.get('username')
    email = data.get('email')
    password = data.get('password')
    full_name = data.get('full_name')
    phone = data.get('phone')
    
    if not username or not email or not password or not full_name:
        return jsonify({'error': 'Заполните все обязательные поля'}), 400
    
    if User.query.filter_by(username=username).first():
        return jsonify({'error': 'Пользователь с таким именем уже существует'}), 400
    
    if User.query.filter_by(email=email).first():
        return jsonify({'error': 'Пользователь с таким email уже существует'}), 400
    
    password_hash = generate_password_hash(password)
    user = User(
        username=username,
        email=email,
        password_hash=password_hash,
        full_name=full_name,
        phone=phone
    )
    
    db.session.add(user)
    db.session.commit()
    
    session['user_id'] = user.id
    session['username'] = user.username
    
    return jsonify({'message': 'Регистрация успешна', 'user': {'id': user.id, 'username': user.username}}), 201


@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    username = data.get('username')
    password = data.get('password')
    
    if not username or not password:
        return jsonify({'error': 'Введите имя пользователя и пароль'}), 400
    
    user = User.query.filter_by(username=username).first()
    
    if user and check_password_hash(user.password_hash, password):
        session['user_id'] = user.id
        session['username'] = user.username
        return jsonify({'message': 'Вход выполнен', 'user': {'id': user.id, 'username': user.username}})
    
    return jsonify({'error': 'Неверное имя пользователя или пароль'}), 401


@app.route('/api/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({'message': 'Выход выполнен'})


@app.route('/api/user', methods=['GET'])
def get_user():
    if 'user_id' not in session:
        return jsonify({'authenticated': False}), 200
    
    user = User.query.get(session['user_id'])
    if user:
        return jsonify({
            'authenticated': True,
            'user': {
                'id': user.id,
                'username': user.username,
                'email': user.email,
                'full_name': user.full_name,
                'is_admin': bool(user.is_admin),
            }
        })
    return jsonify({'authenticated': False}), 200


@app.route('/api/equipment', methods=['GET'])
def get_equipment():
    category = request.args.get('category')
    available_only = request.args.get('available_only', 'false').lower() == 'true'
    q = (request.args.get('q') or '').strip()
    price_min_raw = request.args.get('price_min')
    price_max_raw = request.args.get('price_max')
    
    query = Equipment.query
    
    if category:
        query = query.filter_by(category=category)
    
    if available_only:
        query = query.filter_by(available=True)

    if q:
        like = f"%{q}%"
        query = query.filter(
            db.or_(
                Equipment.name.ilike(like),
                Equipment.description.ilike(like),
                Equipment.category.ilike(like),
            )
        )

    try:
        if price_min_raw not in (None, ''):
            price_min = float(price_min_raw)
            query = query.filter(Equipment.price_per_day >= price_min)
    except Exception:
        return jsonify({'error': 'Неверный параметр price_min'}), 400

    try:
        if price_max_raw not in (None, ''):
            price_max = float(price_max_raw)
            query = query.filter(Equipment.price_per_day <= price_max)
    except Exception:
        return jsonify({'error': 'Неверный параметр price_max'}), 400
    
    equipment_list = query.all()
    
    return jsonify([{
        'id': eq.id,
        'name': eq.name,
        'description': eq.description,
        'category': eq.category,
        'price_per_day': float(eq.price_per_day),
        'available': eq.available,
        'image_url': eq.image_url
    } for eq in equipment_list])


@app.route('/api/equipment/<int:equipment_id>', methods=['GET'])
def get_equipment_detail(equipment_id):
    equipment = Equipment.query.get_or_404(equipment_id)
    return jsonify({
        'id': equipment.id,
        'name': equipment.name,
        'description': equipment.description,
        'category': equipment.category,
        'price_per_day': float(equipment.price_per_day),
        'available': equipment.available,
        'image_url': equipment.image_url
    })


@app.route('/api/rentals', methods=['GET'])
@login_required
def get_rentals():
    user_id = session['user_id']
    rentals = Rental.query.filter_by(user_id=user_id).order_by(Rental.created_at.desc()).all()
    
    return jsonify([{
        'id': r.id,
        'equipment_name': r.equipment.name,
        'start_date': r.start_date.isoformat(),
        'end_date': r.end_date.isoformat(),
        'total_price': float(r.total_price),
        'status': r.status,
        'has_return': r.return_record is not None
    } for r in rentals])


@app.route('/api/rentals', methods=['POST'])
@login_required
def create_rental():
    data = request.json
    equipment_id = data.get('equipment_id')
    start_date_str = data.get('start_date')
    end_date_str = data.get('end_date')
    
    if not equipment_id or not start_date_str or not end_date_str:
        return jsonify({'error': 'Заполните все поля'}), 400
    
    equipment = Equipment.query.get_or_404(equipment_id)
    
    if not equipment.available:
        return jsonify({'error': 'Оборудование недоступно'}), 400
    
    try:
        start_date = datetime.fromisoformat(start_date_str.replace('Z', '+00:00'))
        end_date = datetime.fromisoformat(end_date_str.replace('Z', '+00:00'))
    except:
        return jsonify({'error': 'Неверный формат даты'}), 400
    
    if end_date <= start_date:
        return jsonify({'error': 'Дата окончания должна быть позже даты начала'}), 400
    
    days = (end_date - start_date).days + 1
    total_price = float(equipment.price_per_day) * days
    
    rental = Rental(
        user_id=session['user_id'],
        equipment_id=equipment_id,
        start_date=start_date,
        end_date=end_date,
        total_price=total_price
    )
    
    equipment.available = False
    db.session.add(rental)
    db.session.commit()
    
    return jsonify({
        'id': rental.id,
        'message': 'Оборудование успешно забронировано',
        'total_price': float(total_price)
    }), 201


@app.route('/api/returns', methods=['POST'])
@login_required
def create_return():
    data = request.json
    rental_id = data.get('rental_id')
    notes = data.get('notes', '')
    
    if not rental_id:
        return jsonify({'error': 'Укажите ID аренды'}), 400
    
    rental = Rental.query.get_or_404(rental_id)
    
    if rental.user_id != session['user_id']:
        return jsonify({'error': 'Нет доступа к этой аренде'}), 403
    
    if rental.status != 'active':
        return jsonify({'error': 'Аренда уже завершена'}), 400
    
    if rental.return_record:
        return jsonify({'error': 'Возврат уже оформлен'}), 400
    
    return_record = Return(
        rental_id=rental_id,
        condition=None,
        notes=notes
    )
    
    rental.status = 'completed'
    rental.equipment.available = True
    
    db.session.add(return_record)
    db.session.commit()
    
    return jsonify({
        'id': return_record.id,
        'message': 'Возврат успешно оформлен'
    }), 201


@app.route('/api/categories', methods=['GET'])
def get_categories():
    categories = db.session.query(Equipment.category).distinct().all()
    return jsonify([cat[0] for cat in categories if cat[0]])


@app.route('/api/admin/rentals', methods=['GET'])
@admin_required
def admin_get_all_rentals():
    # Показываем аренды обычных пользователей (без админов)
    rentals = (
        Rental.query.join(User, Rental.user_id == User.id)
        .filter(User.is_admin == False)  # noqa: E712
        .order_by(Rental.created_at.desc())
        .all()
    )
    result = []
    for r in rentals:
        returned = r.return_record is not None
        result.append({
            'id': r.id,
            'user_id': r.user_id,
            'user_username': r.user.username if r.user else '',
            'user_full_name': r.user.full_name if r.user else '',
            'equipment_id': r.equipment_id,
            'equipment_name': r.equipment.name if r.equipment else '',
            'start_date': r.start_date.isoformat(),
            'end_date': r.end_date.isoformat(),
            'total_price': float(r.total_price),
            'status': r.status,
            'returned': returned,
            'return_date': r.return_record.return_date.isoformat() if returned else None,
            'return_condition': r.return_record.condition if returned else None,
            'return_notes': r.return_record.notes if returned else None,
        })
    return jsonify(result)


@app.route('/api/admin/equipment', methods=['GET'])
@admin_required
def admin_get_equipment():
    equipment_list = Equipment.query.order_by(Equipment.created_at.desc()).all()
    return jsonify([{
        'id': eq.id,
        'name': eq.name,
        'description': eq.description,
        'category': eq.category,
        'price_per_day': float(eq.price_per_day),
        'available': bool(eq.available),
        'image_url': eq.image_url,
    } for eq in equipment_list])


@app.route('/api/admin/equipment', methods=['POST'])
@admin_required
def admin_add_equipment():
    data = request.json or {}
    name = (data.get('name') or '').strip()
    category = (data.get('category') or '').strip()
    description = (data.get('description') or '').strip() or None
    image_url = (data.get('image_url') or '').strip() or None
    price_per_day = data.get('price_per_day')

    if not name or not category or price_per_day is None:
        return jsonify({'error': 'Заполните название, категорию и цену'}), 400

    try:
        price = float(price_per_day)
    except Exception:
        return jsonify({'error': 'Неверная цена'}), 400

    if price < 0:
        return jsonify({'error': 'Цена не может быть отрицательной'}), 400

    eq = Equipment(
        name=name,
        category=category,
        description=description,
        image_url=image_url,
        price_per_day=price,
        available=True,
    )
    db.session.add(eq)
    db.session.commit()
    return jsonify({'message': 'Оборудование добавлено', 'id': eq.id}), 201


if __name__ == '__main__':
    with app.app_context():
        db.create_all()
        ensure_schema()

        # Создаём админа (если его ещё нет)
        admin = User.query.filter_by(username=ADMIN_USERNAME).first()
        if not admin:
            admin = User(
                username=ADMIN_USERNAME,
                email='admin@technoprocate.local',
                password_hash=generate_password_hash(ADMIN_PASSWORD),
                full_name='Администратор',
                phone='',
                is_admin=True,
            )
            db.session.add(admin)
            db.session.commit()
        
        # Создаем тестовое оборудование, если его нет
        if Equipment.query.count() == 0:
            sample_equipment = [
                Equipment(
                    name='Дрель Bosch GSB 18V-21',
                    description='Аккумуляторная дрель-шуруповерт с двумя аккумуляторами. Мощность 18В, максимальный крутящий момент 55 Нм.',
                    category='Электроинструменты',
                    price_per_day=500,
                    available=True,
                    image_url=None
                ),
                Equipment(
                    name='Болгарка Makita GA5030',
                    description='Угловая шлифовальная машина 125мм, мощность 720Вт. Подходит для резки и шлифовки металла.',
                    category='Электроинструменты',
                    price_per_day=600,
                    available=True,
                    image_url=None
                ),
                Equipment(
                    name='Перфоратор DeWalt D25143K',
                    description='Перфоратор с тремя режимами работы: сверление, долбление, сверление с ударом. Мощность 800Вт.',
                    category='Электроинструменты',
                    price_per_day=800,
                    available=True,
                    image_url=None
                ),
                Equipment(
                    name='Генератор Fubag TI 6000',
                    description='Бензиновый генератор 5.5 кВт, однофазный. Подходит для питания электроинструментов на стройке.',
                    category='Генераторы',
                    price_per_day=1500,
                    available=True,
                    image_url=None
                ),
                Equipment(
                    name='Сварочный аппарат Ресанта САИ-190',
                    description='Инверторный сварочный аппарат для ручной дуговой сварки. Мощность 190А, вес 4.5кг.',
                    category='Сварочное оборудование',
                    price_per_day=1200,
                    available=True,
                    image_url=None
                ),
                Equipment(
                    name='Компрессор Fubag AC 200/24',
                    description='Поршневой компрессор 200л, производительность 420л/мин. Для пневмоинструмента.',
                    category='Компрессоры',
                    price_per_day=1000,
                    available=True,
                    image_url=None
                ),
            ]
            db.session.add_all(sample_equipment)
            db.session.commit()
    
    app.run(debug=True, host='0.0.0.0', port=5000)
