const ITEMS = [
  { id: 'home', icon: '🏠', label: 'Главная' },
  { id: 'catalog', icon: '🔍', label: 'Категории' },
  { id: 'cart', icon: '🧾', label: 'Итог дня' },
  { id: 'profile', icon: '👤', label: 'Профиль' },
];

export default function BottomNav({ tab, onChange, badge }) {
  return (
    <nav className="nav">
      {ITEMS.map((item) => (
        <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => onChange(item.id)}>
          <span className="nav-icon">{item.icon}</span>
          {item.label}
          {item.id === 'cart' && badge > 0 && <span className="nav-badge">{badge}</span>}
        </button>
      ))}
    </nav>
  );
}
