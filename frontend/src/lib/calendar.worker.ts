import { readCalendar } from './readCalendar';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ items: readCalendar(data.text, data.start, data.end) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error && error.message === 'file_large' ? 'file_large' : 'invalid_file' });
  }
};
