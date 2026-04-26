# DECISIONS.md — Architecture Decision Records

## ADR-001: Шрифт — Onest

**Решение:** Используем [Onest](https://onest.md/en) во всём приложении.

**Обоснование:**
- Современный кириллический гротеск с характером — больше индивидуальности, чем у Inter
- Полностью бесплатный (OFL лицензия)
- Отличная поддержка кириллицы (разрабатывался в том числе для русского языка)
- Читаемый на малых размерах, приятный на крупных заголовках
- Хорошо сочетается с книжно-типографической эстетикой Slovo

**Веса:** Regular (400), Medium (500), SemiBold (600), Bold (700)

---

## ADR-002: Палитра

Финальные токены дизайн-системы:

```
Light:
  background:  #FAFAF7  (тёплый off-white)
  surface:     #F0F0EB
  text:        #1A1A1A
  textSecond:  #6B6B65
  accent:      #2C5F4F  (приглушённый тёмно-зелёный)
  accentLight: #E8F0EE
  border:      #E2E2DC
  destructive: #C0392B

Dark:
  background:  #1C1C1A
  surface:     #252523
  text:        #EDEDE8
  textSecond:  #8A8A82
  accent:      #7FA89A
  accentLight: #253330
  border:      #333330
  destructive: #E05C4B
```

---

## ADR-003: Плашки сообщений — без пузырей

**Решение:** Исходящие сообщения — выровнены вправо, без фона, только текст + время серым. Входящие — слева с тонкой вертикальной чертой (`3px solid accent`).

**Обоснование:** Избегаем визуального шума двух разноцветных пузырей. Это подчёркивает типографичность и спокойствие интерфейса.

---

## ADR-004: Монорепо — npm workspaces без Turborepo

**Решение:** npm workspaces, без Turborepo/NX на старте.

**Обоснование:** Overhead от настройки build orchestration не оправдан на этапе MVP. Переключимся на Turborepo когда пакетов станет больше и build times начнут ощущаться.

---

## ADR-005: ORM — Kysely

**Решение:** Используем [Kysely](https://kysely.dev/) вместо Prisma/Drizzle.

**Обоснование:**
- Типобезопасный query builder без codegen-магии
- Полный контроль над SQL — важно для криптографических операций (нет случайных JOIN-ов)
- Миграции — через `kysely-migration` + чистый SQL-файлы (ревьюируемые)
- Минимальный overhead, хорошо работает с Fastify

---

## ADR-006: WebSocket-мультиплексирование

**Решение:** Один WebSocket-соединение на клиента. Типизированные сообщения через discriminated union по полю `type`.

Форматы:
- `{type: 'ping'}` / `{type: 'pong'}` — keepalive каждые 30s
- `{type: 'send', to, ciphertext, mediaRef?}` — исходящее
- `{type: 'deliver', from, ciphertext, timestamp, msgId}` — входящее
- `{type: 'ack', msgId}` — подтверждение доставки
- `{type: 'typing', conversationId, state}` — индикатор печати
- `{type: 'presence', userId, status}` — онлайн/оффлайн

---

## ADR-007: SMS-провайдер — мок в dev

**Решение:** В `NODE_ENV=development` код верификации печатается в лог сервера вместо реальной отправки SMS. Интерфейс провайдера абстрагирован — подключение Twilio/SMS.ru через переменную `SMS_PROVIDER`.

---

## ADR-008: Локальное хранилище на мобильном

**Решение:** `expo-sqlite` + шифрование через `expo-sqlite/crypto` (SQLCipher под капотом в Expo SDK 51+). Ключ шифрования в Keychain (iOS) / Keystore (Android) через `expo-secure-store`.

**Обоснование:** Не выходим за пределы Expo managed workflow на Phase 1. При необходимости более глубокой нативной интеграции — перейдём на bare workflow.

---

## ADR-009: Signal Protocol — @signalapp/libsignal-client

**Решение:** Используем официальный `@signalapp/libsignal-client` (WASM/Node.js). Для React Native — native module через `@signalapp/libsignal-client/native` с компиляцией под iOS/Android.

**TODO:** Проверить поддержку Expo managed workflow. Если потребует ejecting — переходим на bare при Шаге 4.

---

## ADR-010: Медиа-шифрование

**Решение:** Клиент шифрует медиафайл AES-256-GCM с случайным 32-байтным ключом и 12-байтным IV. Шифротекст заливается на S3. Ключ + IV + mediaRef упаковываются в Signal-сообщение получателю.

Метаданные на сервере: только размер блоба, MIME-тип (зашифрован), TTL. Имя файла не хранится.
