// Демоданные: общий многоуровневый граф (companies + relations).
// Одна компания помечена main: true — её связи красятся, остальные серые.
window.SAMPLE = {
  // НЕОБЯЗАТЕЛЬНО: переопределение стилей. Любое поле можно опустить — берётся дефолт ФинИнфо.
  style: {
    main: { border: "#2563EB", background: "#E9EFFE" },
    node: { border: "#D2E2FF", background: "#F6F8F9", sizeMin: 14, sizeMax: 42, sizeScale: "sqrt" },
    edge: {
      incoming: "#3FA45B",          // связь нашей компании, нам должны — зелёный
      outgoing: "#FA3B3B",          // связь нашей компании, мы должны — красный
      neutral: "#AAB2BD",           // чужие связи / закрытый счёт — серый
      widthMin: 1.5, widthMax: 14, widthScale: "sqrt",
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
    // --- связи нашей компании (красятся) ---
    { from: "main", to: "alfa", rows: [          // мы должны Альфе → красный
      { code: "60.01", sumDt: 500000, sumCt: 800000, sumDtEnd: 0, sumCtEnd: 300000 }
    ]},
    { from: "main", to: "gazprom", rows: [        // Газпром должен нам → зелёный
      { code: "60.01", sumDt: 8000000, sumCt: 7500000, sumDtEnd: 500000, sumCtEnd: 0 },
      { code: "60.02", sumDt: 2000000, sumCt: 2000000, sumDtEnd: 0, sumCtEnd: 0 }
    ]},
    { from: "gamma", to: "main", rows: [          // мы должны Гамме → красный (main — должник)
      { code: "60.01", sumDt: 800000, sumCt: 600000, sumDtEnd: 200000, sumCtEnd: 0 }
    ]},

    // --- чужие связи (серые, многоуровневая цепочка) ---
    { from: "alfa", to: "beta", rows: [
      { code: "60.01", sumDt: 1071000, sumCt: 1071000, sumDtEnd: 0, sumCtEnd: 0 }
    ]},
    { from: "beta", to: "gamma", rows: [
      { code: "60.01", sumDt: 300000, sumCt: 450000, sumDtEnd: 0, sumCtEnd: 150000 }
    ]},
    { from: "gazprom", to: "delta", rows: [
      { code: "60.01", sumDt: 18976064.04, sumCt: 18976064.04, sumDtEnd: 0, sumCtEnd: 0 }
    ]},
    { from: "delta", to: "alfa", rows: [
      { code: "60.02", sumDt: 250000, sumCt: 120000, sumDtEnd: 130000, sumCtEnd: 0 }
    ]}
  ]
};
