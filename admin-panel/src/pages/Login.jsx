import { useState } from 'react';
import { api, setToken } from '../api';

export default function Login({ onSuccess }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { token } = await api.login(password);
      setToken(token);
      onSuccess();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-logo">💰</div>
        <h1>Janob Soqqa</h1>
        <p>Админ-панель твоих финансов</p>
        <input
          className="input"
          type="password"
          placeholder="Пароль из файла .env"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="btn btn-primary" disabled={!password || loading}>{loading ? 'Вхожу…' : 'Войти'}</button>
        {error && <div className="form-error">{error}</div>}
      </form>
    </div>
  );
}
