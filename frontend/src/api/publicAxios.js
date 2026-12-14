import axios from "axios";

const publicApi = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
});

publicApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.data?.error) {
      const { error: errorObj } = error.response.data;
      error.response.data.message = errorObj.message;
      error.response.data.code = errorObj.code;
      error.response.data.details = errorObj.details;
    }
    return Promise.reject(error);
  },
);

export default publicApi;
