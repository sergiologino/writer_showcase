# Деплой frontend (Vite + React)

Результат сборки: статические файлы в **`apps/web/dist`**.

По умолчанию клиент ходит в API по **относительным** путям `/api/...` (тот же origin, что у страницы, или прокси Vite в dev).

**Раздельные домены:** перед сборкой задайте `VITE_API_BASE_URL` (см. `apps/web/.env.example`), например `https://api.example.com` **без** хвостового слэша. Тогда запросы уйдут на этот хост; в настройках backend укажите реальный origin фронта через `PUBLISHER_CORS_ALLOWED_ORIGINS_0`.

Рекомендуемый продакшен-вариант при одном домене: `https://app.example.com` — статика + reverse proxy для `/api/*` → Spring Boot.

---

## 0. Docker-образ для автоматизированного деплоя

В `apps/web/Dockerfile` добавлен production-образ:

- stage `node:22-alpine` выполняет `npm install && npm run build:bundle` (проверка TypeScript и сборка Vite); тесты выполняются перед отправкой коммита через корневой `npm run build`;
- runtime `nginx:1.27-alpine` отдаёт `dist`;
- публичные маршруты `/` и `/blog/...` проксируются на backend для HTML с текстом и метаданными в первом ответе;
- SPA fallback: прямой заход на `/app/...` возвращает `index.html`;
- `/api/*`, `/robots.txt` и `/sitemap.xml` проксируются на backend через переменную `API_UPSTREAM`;
- `/health` возвращает `ok`.

Backend должен быть доступен как `API_UPSTREAM`; при его временной недоступности Nginx возвращает SPA для публичных URL как резервный ответ. Файлы `/assets/app.css` и `/assets/app.js` имеют стабильные имена и заголовок `Cache-Control: no-cache`; остальные ресурсы с хешами остаются долгоживущими. Frontend и backend следует выпускать согласованной версией.

Nginx разрешает hostname из `API_UPSTREAM` при запросе. Если backend ещё не запущен или не находится в той же Docker-сети, контейнер frontend всё равно стартует и отдаёт SPA и `/health`, а proxy-маршруты временно возвращают `502`. Для восстановления API укажите в `API_UPSTREAM` фактическое имя backend в сети Coolify и проверьте, что оба контейнера подключены к одной сети. Имя `api` по умолчанию подходит только там, где такой сервис действительно существует (например, в `docker-compose.coolify.yml`).

Локальная сборка образа из папки `apps/web`:

```text
docker build -t publisher-web .
```

Запуск рядом с backend:

```text
docker run --rm -p 8081:80 \
  -e API_UPSTREAM=http://host.docker.internal:8080 \
  publisher-web
```

Для серверного Docker network обычно указывайте hostname backend-сервиса:

```text
API_UPSTREAM=http://publisher-api:8080
```

Если API живёт на отдельном публичном origin и прокси `/api` не нужен, можно собрать фронт с build arg:

```text
docker build --build-arg VITE_API_BASE_URL=https://api.example.com -t publisher-web .
```

В большинстве продакшен-сценариев предпочтительнее один публичный домен и proxy `/api`.

---

## 1. Локальная разработка

```text
cd apps/web
npm install
npm run dev
```

По умолчанию Vite: **http://localhost:5173**. Прокси в `vite.config.ts` пересылает `/api` на `http://localhost:8080`. Backend должен быть запущен отдельно (см. `docs/DEPLOY_BACKEND.md`).

Сборка без публикации:

```text
npm run build
```

Проверка превью:

```text
npm run preview
```

Превью **не** настраивает прокси на 8080 автоматически; для полной проверки API локально удобнее `dev` или связка nginx (см. ниже).

---

## 2. Локальный «как в проде»: статика + backend

1. Соберите фронт: `npm run build` в `apps/web`.
2. Поднимите backend на `8080`.
3. Настройте Nginx (или Caddy) на одном порту, например 8081:

   - `location = /` и `location /blog/` → `proxy_pass http://127.0.0.1:8080`;
   - `location /` → root `.../apps/web/dist`, `try_files $uri $uri/ /index.html` (SPA fallback для кабинета);
   - `location /api/` → `proxy_pass http://127.0.0.1:8080`.

Так вы проверяете CORS и пути так же, как на сервере.

---

## 3. Деплой на сервере (статика + reverse proxy)

### 3.1. Только статика

Одна только статика не обеспечивает серверный HTML для публичных страниц. Если используется хостинг статики, нужен отдельный edge/reverse proxy для `/` и `/blog/...` на backend. GitHub Pages **не** подойдёт без отдельного API на том же домене из-за относительных `/api`.

### 3.2. Nginx (пример фрагмента)

```nginx
server {
    server_name app.example.com;
    root /var/www/publisher-web/dist;
    index index.html;

    location = / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /blog/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location ~ ^/assets/app\.(css|js)$ {
        try_files $uri =404;
        add_header Cache-Control "no-cache";
    }

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

После правок: `nginx -t`, перезагрузка Nginx. Backend слушает внутренний адрес (здесь `127.0.0.1:8080`).

---

## 4. Coolify

В production проекта Publisher на `myposts.pro` frontend входит в ресурс **`publisher-compose`** (`docker-compose.coolify.yml`). Отдельный ресурс **`writer_showcase:publisher-front`** развёртывает другой экземпляр frontend; его деплой не обновляет `myposts.pro`. Перед деплоем сверяйте домен ресурса с адресом, который открывает пользователь.

### 4.1. Один сайт: статика + прокси API

Зависит от возможностей вашей версии Coolify:

1. **Static site** (или аналог):  
   - Корень репозитория или подкаталог **`apps/web`**.  
   - Команда сборки образа: `npm install && npm run build:bundle`. Полная проверка с тестами: `npm run build` в корне репозитория.
   - Публикуемая папка: **`dist`**.

2. Если Coolify позволяет добавить **маршруты / прокси** для `/`, `/blog/...` и `/api` на внутренний сервис backend — включите их и укажите URL контейнера/сервиса API (порт 8080). Путь `/app/...` остаётся на статике.

3. Если отдельного «объединяющего» ресурса нет: поднимите **один** публичный сервис с образом **Nginx** (или Caddy), где в контейнер кладёте `dist` и конфиг как в п. 3.2, а `proxy_pass` указывает на hostname сервиса backend в docker-сети Coolify (например `http://publisher-api:8080`).

### 4.2. Два ресурса: только фронт и только API

- Фронт: static, домен `app.example.com`.  
- API: домен `api.example.com`.

Без доработки кода фронт будет стучаться в `app.example.com/api`, а не в `api.example.com`. Варианты:

- вынести фронт за тот же домен, что и API, через gateway (предпочтительно);
- или добавить в проект переменную **`VITE_API_BASE_URL`** и использовать её в `fetch` (отдельная задача на код).

Для MVP ориентируйтесь на **один домен и прокси `/api`**.

### 4.3. Переменные сборки

- **`VITE_API_BASE_URL`** — если API на другом origin; иначе оставьте пустым и используйте общий домен с proxy.
- **`VITE_OAUTH_BASE_URL`** — публичный URL backend для перехода на `/oauth2/authorization/google` и `/oauth2/authorization/yandex`; в продакшене задайте явно, иначе dev-дефолт `http://localhost:8080` приведёт пользователей на localhost.
- **`PUBLISHER_CORS_ALLOWED_ORIGINS_0`** на backend должен совпадать с URL, с которого открывается SPA.

Другие `VITE_*` при необходимости добавляются позже (аналитика и т.д.).

### 4.4. Кэш и SPA

Для HTML с `index.html` обычно отключают агрессивный кэш или короткий `Cache-Control`, а для файлов с хэшем в имени (`assets/*.js`) — длинный кэш. Coolify/ Nginx defaults при необходимости подстройте вручную.

---

## 5. Чеклист

- `npm run build` проходит без ошибок.
- Открытие корня сайта отдаёт SPA; прямой заход на `/app/feed` не даёт 404 на сервере (настроен fallback на `index.html`).
- Запросы из браузера к `/api/...` доходят до Spring Boot (вкладка Network).
- `/robots.txt` и `/sitemap.xml` открываются на публичном домене и отдают данные backend.
- В настройках backend указан тот же origin в `PUBLISHER_CORS_ALLOWED_ORIGINS_0`, что и у пользовательского URL фронта.
