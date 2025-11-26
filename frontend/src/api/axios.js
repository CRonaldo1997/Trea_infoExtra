import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:9000',
});

api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Prevent caching
  config.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  config.headers['Pragma'] = 'no-cache';
  config.headers['Expires'] = '0';

  console.log('[API] Request:', config.method.toUpperCase(), config.url);
  return config;
});

// Add response interceptor to catch errors
api.interceptors.response.use(
  (response) => {
    console.log('[API] Response:', response.status, response.config.url);
    return response;
  },
  (error) => {
    console.error('[API] Error:', error.config?.url, error.response?.status, error.message);
    if (error.response) {
      console.error('[API] Error response data:', error.response.data);
    }
    return Promise.reject(error);
  }
);

export default api;
