// Bara publika uppgifter. Inga hemligheter här.
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const API = local ? '/api' : 'https://noamtwazmbtrnyqdmplf.supabase.co/functions/v1/fynd-api';
export const SCAN_DOC = 'https://github.com/addebananen/fyndradar/blob/main/SCAN.md';
