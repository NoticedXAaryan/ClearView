const TONES = { packed: 'calm', shipped: 'good', failed: 'bad' };
export const toneFor = (status) => TONES[status] ?? 'calm';
