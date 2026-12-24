/* Data-only catalog of campaign worlds and ordered levels.
   Add future content here; keep gameplay rules in index.html. */
window.STAR_CATCHER_CATALOG = Object.freeze({
  worlds: Object.freeze([
    { id: 'first-flight', name: 'ПЕРВЫЙ ПОЛЁТ', description: 'Спокойный сектор для первых испытаний.', icon: '🌍', accent: '#73dfff',
      visual: { name: 'ПЕРВЫЙ ПОЛЁТ', top: '#102f50', bottom: '#050d20', nebula: '#397fc8', accent: '#73dfff', planet: ['#d8f4ff','#68a9d8','#244b83','#101d43'], ring: '#83dfff', kind: 'calm' } },
    { id: 'amethyst-depth', name: 'АМЕТИСТОВАЯ ГЛУБИНА', description: 'Кристаллические поля и фиолетовые туманности.', icon: '🔮', accent: '#d7a2ff',
      visual: { name: 'АМЕТИСТОВАЯ ГЛУБИНА', top: '#291b52', bottom: '#09091f', nebula: '#a34ee8', accent: '#d7a2ff', planet: ['#f0d9ff','#a16bd1','#57328e','#1c143e'], ring: '#d7a2ff', kind: 'crystal' } },
    { id: 'fire-frontier', name: 'ОГНЕННЫЙ РУБЕЖ', description: 'Жаркие орбиты и огненные облака.', icon: '🔥', accent: '#ffad58',
      visual: { name: 'ОГНЕННЫЙ РУБЕЖ', top: '#4b1b28', bottom: '#160914', nebula: '#ff593b', accent: '#ffad58', planet: ['#fff0bd','#ff9850','#a83232','#3a101d'], ring: '#ff8750', kind: 'fire' } },
    { id: 'ice-abyss', name: 'ЛЕДЯНАЯ БЕЗДНА', description: 'Ледяные кольца и сияющие кристаллы.', icon: '❄️', accent: '#9df5ff',
      visual: { name: 'ЛЕДЯНАЯ БЕЗДНА', top: '#123b55', bottom: '#061321', nebula: '#53d9ff', accent: '#b8f5ff', planet: ['#f2ffff','#9be9f5','#397d9f','#102c4a'], ring: '#9df5ff', kind: 'ice' } },
    { id: 'universe-heart', name: 'СЕРДЦЕ ВСЕЛЕННОЙ', description: 'Космическое ядро — финальное испытание.', icon: '✨', accent: '#ffd778',
      visual: { name: 'СЕРДЦЕ ВСЕЛЕННОЙ', top: '#321a50', bottom: '#08091e', nebula: '#f36cce', accent: '#ffe58c', planet: ['#fff8dc','#f3a5d7','#9b4baf','#251747'], ring: '#ffd778', kind: 'core' } },
    { id: 'comet-belt', name: 'ПОЯС ЗАТЕРЯННЫХ КОМЕТ', description: 'Ледяные ядра, пылевые шлейфы и древние орбиты.', icon: '☄️', accent: '#80E7D7',
      visual: { name: 'ПОЯС ЗАТЕРЯННЫХ КОМЕТ', top: '#16334F', bottom: '#050D1B', nebula: '#3A8FA8', accent: '#80E7D7', planet: ['#E7FFF5','#78BDB2','#326B78','#102C3A'], ring: '#9CEAD8', kind: 'comet' } }
  ]),
  levels: Object.freeze([
    { id: 'level-01', worldId: 'first-flight', targetStars: 8, durationSeconds: 30 },
    { id: 'level-02', worldId: 'amethyst-depth', targetStars: 10, durationSeconds: 30 },
    { id: 'level-03', worldId: 'fire-frontier', targetStars: 12, durationSeconds: 30 },
    { id: 'level-04', worldId: 'ice-abyss', targetStars: 14, durationSeconds: 30 },
    { id: 'level-05', worldId: 'universe-heart', targetStars: 16, durationSeconds: 30 },
    { id: 'level-06', worldId: 'comet-belt', targetStars: 16, durationSeconds: 30 },
    { id: 'level-07', worldId: 'comet-belt', targetStars: 16, durationSeconds: 30 },
    { id: 'level-08', worldId: 'comet-belt', targetStars: 17, durationSeconds: 30 }
  ])
});
