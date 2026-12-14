import { MapPin, Clock, Package } from 'lucide-react';

export default function FoodCard({ food }) {
  return (
    <article className="food-card">
      <div className="food-image">
        <img src={food.image} alt={food.name} loading="lazy" />
        <span className="food-tag">Sample listing</span>
      </div>

      <div className="food-content">
        <h3>{food.name}</h3>
        <p>{food.description}</p>

        <div className="food-detail">
          <span><Package size={15} /> {food.quantity}</span>
          <span><Clock size={15} /> {food.time}</span>
        </div>

        <div className="food-location">
          <MapPin size={16} /> {food.location}
        </div>
      </div>
    </article>
  );
}