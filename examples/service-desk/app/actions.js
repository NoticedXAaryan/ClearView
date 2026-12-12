const NEXT = { start: 'Press Begin', choices: 'Choose a topic', details: 'Tick the box to continue', failed: 'You can try again' };
/** The hint under the page. */
export const actionFor = ({ status }) => NEXT[status] ?? '';
