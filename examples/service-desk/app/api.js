/** Ask the desk for help. The demo answers the first attempt with an error. */
export async function requestHelp(attempt) {
  const response = await fetch(attempt === 1 ? '/api/requests/first' : '/api/requests/retry');
  if (!response.ok) throw new Error('The desk did not answer');
  return response.json();
}
