# Ігри – правила репозиторію

- Кожна гра – окрема тека в корені. Лендінг – `index.html` у корені, список ігор – масив `GAMES` у ньому.
- Ігри працюють як Telegram Mini App на GitHub Pages (`main`, корінь). Публічний репозиторій: не додавай сюди токени, username бота чи особисті дані.
- Логіку гри тримай окремо від DOM (як `breakthrough/js/engine.js`), щоб її можна було тестувати в Node. Тести: `npm test` (через `~/.claude/bin/run-tests`).
- Після зміни гри збільш `?v=N` у її `index.html`.
- Ключі збереження унікальні для кожної гри: `grill_master_v1`, `breakthrough_v1`, `hexcascade_v1` (і `hexcascade_v1_run` – незавершений рівень, лише localStorage).
