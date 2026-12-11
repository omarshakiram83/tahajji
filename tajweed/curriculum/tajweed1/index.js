// مقرر تجويد 1 — لإضافة مقرر جديد (تجويد 2…) أنشئ مجلدًا مماثلًا وسجّله في js/present/curricula.js
import l01 from './l01.js'; import l02 from './l02.js'; import l03 from './l03.js'; import l04 from './l04.js';
import l05 from './l05.js'; import l06 from './l06.js'; import l07 from './l07.js'; import l08 from './l08.js';
import l09 from './l09.js'; import l10 from './l10.js'; import l11 from './l11.js'; import l12 from './l12.js';
import quranMap from './quran-map.js';

export default {
  id: 'tajweed1',
  title: 'تجويد 1 — المستوى الأول',
  subtitle: 'رواية حفص عن عاصم من طريق الشاطبية',
  source: 'منهج دبلوم تجويد – المستوى الأول (معهد الداني للقراءات والتجويد)',
  lessons: [l01, l02, l03, l04, l05, l06, l07, l08, l09, l10, l11, l12],
  quranMap
};
