// Демоданные ТЗ 0.3: companies + relations, ОСВ приходит по всем парам.
// Строки связи — ведомость стороны `from` по контрагенту `to`.
// Пары подобраны так, чтобы показать все случаи разбора: встречные роли (60 и 62 сразу),
// авансы выданные и полученные, ведомость без разбивки по субсчетам, закрытые расчёты.
window.SAMPLE = {
  // НЕОБЯЗАТЕЛЬНО: переопределение стилей. Любое поле можно опустить — берётся дефолт ФинИнфо.
  style: {
    main: { border: "#3FA45B", background: "#FFFFFF", badge: "Ваша компания", avatarBg: "#252C32" },
    node: { border: "#D2E2FF", background: "#F6F8F9", size: 26 },
    edge: {
      goods: "#2563EB",             // движение товара — синий
      money: "#FA3B3B",             // движение денег — красный
      width: 2,
      labelMode: "short"            // "short" | "full" | "none"
    }
  },

  companies: [
    { id: "main", name: "ООО «Наша компания»", inn: "7700000001", main: true },
    { id: "alfa", name: "ООО «Альфа»", inn: "7701000001" },
    { id: "beta", name: "ООО «Бета»", inn: "7702000002" },
    { id: "gamma", name: "ООО «Гамма»", inn: "7703000003" },
    { id: "delta", name: "ООО «Дельта»", inn: "7704000004" },
    {
      id: "gazprom", name: "ПАО «Газпром»", inn: "7736050003",
      image: "https://upload.wikimedia.org/wikipedia/commons/0/08/Gazprom_logo_in_russian_languaje.svg"
    }
  ],

  relations: [
    // встречные роли: Альфе и продаём, и у неё покупаем -> все четыре дуги
    { from: "main", to: "alfa", rows: [
      { code: "62.01", sumDt: 4200000, sumCt: 3900000, sumDtEnd: 300000, sumCtEnd: 0 },  // отгрузили, часть не оплачена
      { code: "60.01", sumDt: 1500000, sumCt: 2000000, sumDtEnd: 0, sumCtEnd: 500000 },  // купили, часть не оплатили
      { code: "60.02", sumDt: 200000, sumCt: 0, sumDtEnd: 200000, sumCtEnd: 0 }          // выдан аванс, поставки нет
    ]},

    // только закупка, расчёты закрыты полностью
    { from: "main", to: "gazprom", rows: [
      { code: "60.01", sumDt: 8000000, sumCt: 8000000, sumDtEnd: 0, sumCtEnd: 0 }
    ]},

    // ведомость со стороны Гаммы: она поставщик, мы покупатель
    { from: "gamma", to: "main", rows: [
      { code: "62.01", sumDt: 950000, sumCt: 750000, sumDtEnd: 200000, sumCtEnd: 0 },    // мы не доплатили Гамме
      { code: "62.02", sumDt: 0, sumCt: 120000, sumDtEnd: 0, sumCtEnd: 120000 }          // Гамма получила аванс, не отгрузила
    ]},

    // ведомость без разбивки по субсчетам — счёт одной строкой
    { from: "alfa", to: "beta", rows: [
      { code: "60", sumDt: 1071000, sumCt: 1071000, sumDtEnd: 0, sumCtEnd: 0 }
    ]},

    // связь между контрагентами, нашей компании не касается
    { from: "gazprom", to: "delta", rows: [
      { code: "62.01", sumDt: 18976064.04, sumCt: 15000000, sumDtEnd: 3976064.04, sumCtEnd: 0 }
    ]},

    { from: "delta", to: "alfa", rows: [
      { code: "62.01", sumDt: 640000, sumCt: 640000, sumDtEnd: 0, sumCtEnd: 0 },
      { code: "62.02", sumDt: 0, sumCt: 130000, sumDtEnd: 0, sumCtEnd: 130000 }
    ]}
  ]
};
