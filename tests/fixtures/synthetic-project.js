// All rates and dimensions below are synthetic demo values.
export const syntheticProject = {
  id: 'demo-project',
  currency: 'INR',
  spaces: [
    {
      id: 'demo-room',
      items: [
        {
          id: 'demo-floor',
          measurement: {
            kind: 'area',
            first: { value: '350', unit: 'cm' },
            second: { value: '2400', unit: 'mm' },
          },
          rate: { amount: '10.25', unit: 'm2' },
        },
        {
          id: 'demo-trim',
          measurement: { kind: 'linear', length: { value: '2.75', unit: 'm' } },
          rate: { amount: '0.15', unit: 'cm' },
        },
      ],
    },
    {
      id: 'demo-entry',
      items: [
        {
          id: 'demo-fittings',
          measurement: { kind: 'count', count: '3' },
          rate: { amount: '2.10', unit: 'each' },
        },
        {
          id: 'demo-setup',
          measurement: { kind: 'lumpSum' },
          rate: { amount: '8.50', unit: 'lot' },
        },
      ],
    },
  ],
};
