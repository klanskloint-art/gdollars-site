# AVENUE GLOBAL — папка владельца

Это единая папка с документацией проекта. Рабочий код и каталог остаются в своих исходных папках репозитория, чтобы не создавать устаревающие дубликаты. Ссылки ниже ведут прямо на актуальные файлы ветки `main`.

## 1. Мозг и интерфейс магазина
- [Основная логика магазина — assets/app.js](https://github.com/klanskloint-art/gdollars-site/blob/main/assets/app.js)
- [Настройки магазина — config.js](https://github.com/klanskloint-art/gdollars-site/blob/main/config.js)
- [Главная страница — index.html](https://github.com/klanskloint-art/gdollars-site/blob/main/index.html)
- [Стили и дизайн — assets/styles.css](https://github.com/klanskloint-art/gdollars-site/blob/main/assets/styles.css)
- [Языки и переводы — assets/i18n.js](https://github.com/klanskloint-art/gdollars-site/blob/main/assets/i18n.js)

## 2. Товары и цены
- [Основной каталог — data/feed.js](https://github.com/klanskloint-art/gdollars-site/blob/main/data/feed.js)
- [Категории каталога — data/feed-categories.js](https://github.com/klanskloint-art/gdollars-site/blob/main/data/feed-categories.js)
- [Проверенные цены размеров для четырёх товаров — data/pont-four-product-variants.js](https://github.com/klanskloint-art/gdollars-site/blob/main/data/pont-four-product-variants.js)
- [Другие подтверждённые таблицы цен размеров — папка data](https://github.com/klanskloint-art/gdollars-site/blob/main/data)

## 3. Импорт и сервер
- [Импортёр PONT — tools/pont_import.py](https://github.com/klanskloint-art/gdollars-site/blob/main/tools/pont_import.py)
- [Сборщик цен вариантов — tools/pont_size_price_collector.py](https://github.com/klanskloint-art/gdollars-site/blob/main/tools/pont_size_price_collector.py)
- [Проверка вариантов — tools/pont_variant_probe.py](https://github.com/klanskloint-art/gdollars-site/blob/main/tools/pont_variant_probe.py)
- [Сервер API — api/main.py](https://github.com/klanskloint-art/gdollars-site/blob/main/api/main.py)
- [Dockerfile API — api/Dockerfile](https://github.com/klanskloint-art/gdollars-site/blob/main/api/Dockerfile)
- [Настройка Render — render.yaml](https://github.com/klanskloint-art/gdollars-site/blob/main/render.yaml)
- [GitHub Actions — автоматизация импорта](https://github.com/klanskloint-art/gdollars-site/blob/main/.github/workflows/pont-import.yml)

## 4. Документы
- [Управление проектом — OWNER_GUIDE.md](OWNER_GUIDE.md)
- [Утверждённая дизайн-система — DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)
- [Сервер PONT API — SERVER_API.md](SERVER_API.md)
- [Импорт и каталог — CATALOG_AND_IMPORT.md](CATALOG_AND_IMPORT.md)

## Важно
- Папка содержит документацию и навигацию по рабочим исходникам; она не заменяет production-файлы.
- Не заменяйте весь каталог или настройки без резервной копии.
- Не размещайте приватные токены, пароли и секреты в публичном репозитории.
- После изменения кода проверяйте GitHub Actions и публикацию сайта.

Сайт: https://klanskloint-art.github.io/gdollars-site/
Репозиторий: https://github.com/klanskloint-art/gdollars-site
