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
      visual: { name: 'ПОЯС ЗАТЕРЯННЫХ КОМЕТ', top: '#16334F', bottom: '#050D1B', nebula: '#3A8FA8', accent: '#80E7D7', planet: ['#E7FFF5','#78BDB2','#326B78','#102C3A'], ring: '#9CEAD8', kind: 'comet' } },
    { id: 'aurora-rift', name: 'ПОЛЯРНЫЙ РАЗЛОМ', description: 'Светящиеся кристаллы и холодные потоки за краем галактики.', icon: '🌈', accent: '#6FE8C5',
      visual: { name: 'ПОЛЯРНЫЙ РАЗЛОМ', top: '#103D4A', bottom: '#050F24', nebula: '#45BB9A', accent: '#6FE8C5', planet: ['#C6FFF0','#66D9B6','#287F91','#14294A'], ring: '#83F7DC', kind: 'crystal' } },
    { id: 'solar-reef', name: 'СОЛНЕЧНЫЙ РИФ', description: 'Янтарные горизонты, горячие дуги и свет далёких звёзд.', icon: '☀️', accent: '#FFC46A',
      visual: { name: 'СОЛНЕЧНЫЙ РИФ', top: '#553218', bottom: '#1C0E20', nebula: '#D46B3A', accent: '#FFC46A', planet: ['#FFF0B7','#F5B456','#B65A36','#442339'], ring: '#FFD68A', kind: 'fire' } },
    { id: 'midnight-nebula', name: 'ПОЛУНОЧНАЯ ТУМАННОСТЬ', description: 'Тёмно-синие орбиты, розовая пыль и мерцание дальних солнц.', icon: '🌌', accent: '#C6A5FF',
      visual: { name: 'ПОЛУНОЧНАЯ ТУМАННОСТЬ', top: '#211B50', bottom: '#08091B', nebula: '#B15EDB', accent: '#C6A5FF', planet: ['#E7C3FF','#9576E5','#4F438E','#181C42'], ring: '#D9A6F5', kind: 'calm' } },
    { id: 'chronos-rings', name: 'КОЛЬЦА ХРОНОСА', description: 'Древние золотые орбиты вокруг бирюзового космического ядра.', icon: '🪐', accent: '#F6DB8E',
      visual: { name: 'КОЛЬЦА ХРОНОСА', top: '#183B46', bottom: '#081621', nebula: '#62A6A7', accent: '#F6DB8E', planet: ['#DCFCE8','#82D3C4','#3E888A','#183747'], ring: '#F6DB8E', kind: 'core' } }
  ]),
  levels: Object.freeze([
    { id: 'level-01', worldId: 'first-flight', targetStars: 8, durationSeconds: 30 },
    { id: 'level-02', worldId: 'amethyst-depth', targetStars: 10, durationSeconds: 30 },
    { id: 'level-03', worldId: 'fire-frontier', targetStars: 12, durationSeconds: 30 },
    { id: 'level-04', worldId: 'ice-abyss', targetStars: 14, durationSeconds: 30 },
    { id: 'level-05', worldId: 'universe-heart', targetStars: 16, durationSeconds: 30 },
    { id: 'level-06', worldId: 'comet-belt', targetStars: 16, durationSeconds: 30 },
    { id: 'level-07', worldId: 'comet-belt', targetStars: 16, durationSeconds: 30 },
    { id: 'level-08', worldId: 'comet-belt', targetStars: 17, durationSeconds: 30 },
    { id: 'level-09', worldId: 'aurora-rift', targetStars: 17, durationSeconds: 35 },
    { id: 'level-10', worldId: 'aurora-rift', targetStars: 18, durationSeconds: 35 },
    { id: 'level-11', worldId: 'aurora-rift', targetStars: 18, durationSeconds: 40 },
    { id: 'level-12', worldId: 'solar-reef', targetStars: 18, durationSeconds: 40 },
    { id: 'level-13', worldId: 'solar-reef', targetStars: 19, durationSeconds: 40 },
    { id: 'level-14', worldId: 'solar-reef', targetStars: 19, durationSeconds: 40 },
    { id: 'level-15', worldId: 'midnight-nebula', targetStars: 20, durationSeconds: 40 },
    { id: 'level-16', worldId: 'midnight-nebula', targetStars: 20, durationSeconds: 40 },
    { id: 'level-17', worldId: 'midnight-nebula', targetStars: 20, durationSeconds: 40 },
    { id: 'level-18', worldId: 'chronos-rings', targetStars: 21, durationSeconds: 40 },
    { id: 'level-19', worldId: 'chronos-rings', targetStars: 21, durationSeconds: 40 },
    { id: 'level-20', worldId: 'chronos-rings', targetStars: 22, durationSeconds: 40 }
  ])
});
