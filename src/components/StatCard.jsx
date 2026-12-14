export default function StatCard({ icon: Icon, value, label }) {
  return (
    <div className="stat-card">
      <div className="stat-icon">
        <Icon size={25} />
      </div>
      <h3>{value}</h3>
      <p>{label}</p>
    </div>
  );
}