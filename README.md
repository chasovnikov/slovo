# Slovo

Приватный мессенджер. Только переписка. E2E шифрование по умолчанию.

## Структура монорепо

```
slovo/
├── apps/
│   ├── mobile/        React Native + Expo (iOS & Android)
│   └── server/        Fastify + WebSocket + PostgreSQL
├── packages/
│   ├── protocol/      Типы wire-формата (shared)
│   ├── crypto/        Обёртки над libsignal
│   └── ui/            Дизайн-система (токены + компоненты)
├── infra/
│   └── docker-compose.yml   PostgreSQL + Redis + MinIO
├── DECISIONS.md       ADR — принятые архитектурные решения
├── BACKLOG.md         Идеи на потом
└── SPEC.md            Спецификация продукта
```

## Быстрый старт

### Требования

- Node.js 20+
- Docker + Docker Compose
- Expo CLI (`npm install -g expo-cli`)

### 1. Установка зависимостей

```bash
cd slovo
npm install
```

### 2. Переменные окружения

```bash
cp .env.example apps/server/.env
# Отредактируйте apps/server/.env при необходимости
```

### 3. Запуск инфраструктуры

```bash
docker compose -f infra/docker-compose.yml up -d
```

Сервисы:
- PostgreSQL: `localhost:5432`
- Redis: `localhost:6379`
- MinIO: `localhost:9000` (консоль: `localhost:9001`, логин: `minioadmin/minioadmin`)

### 4. Миграции базы данных

```bash
npm run migrate --workspace=apps/server
```

### 5. Запуск сервера

```bash
npm run dev:server
# Сервер стартует на http://localhost:3000
# Healthcheck: GET /api/v1/health
```

### 6. Запуск мобильного приложения

```bash
cd apps/mobile
npx expo start
# Сканируйте QR в Expo Go или запустите симулятор
```

## Статус реализации

| Шаг | Описание | Статус |
|-----|----------|--------|
| 0 | Монорепо, инфра, скелеты, дизайн-система | ✅ |
| 1 | Бэкенд: auth (телефон, JWT, профиль) | 🔲 |
| 2 | Бэкенд: Signal ключи, WebSocket, очередь | 🔲 |
| 3 | Мобильный: навигация, онбординг, SQLite | 🔲 |
| 4 | Мобильный: интеграция Signal Protocol | 🔲 |
| 5 | Чат 1-на-1: текст, ответы, редактирование | 🔲 |
| 6 | Медиа: фото, видео, голосовые, документы | 🔲 |
| 7 | Группы до 8 человек | 🔲 |
| 8 | Голосовые звонки WebRTC | 🔲 |
| 9 | Полировка: push, биометрия, удаление аккаунта | 🔲 |

## Ключевые решения

Все архитектурные решения зафиксированы в [DECISIONS.md](DECISIONS.md).

- **Шрифт:** Onest (кириллический гротеск, бесплатный)
- **Палитра:** тёплый off-white `#FAFAF7`, акцент `#2C5F4F` (dark: `#7FA89A`)
- **Плашки сообщений:** без пузырей — свои вправо без фона, чужие с вертикальной чертой
- **ORM:** Kysely + чистые SQL-миграции
- **Realtime:** собственный WebSocket (не Firebase/Supabase)
- **Шифрование:** Signal Protocol через `@signalapp/libsignal-client`

## Разработка

```bash
# Проверка типов во всех пакетах
npm run typecheck

# Тесты
npm run test

# Сборка
npm run build
```
