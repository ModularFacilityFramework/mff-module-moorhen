export function errorText(err) {
  return (err && err.response && err.response.data && err.response.data.message) || (err && err.message) || 'Request failed';
}
