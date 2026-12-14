import {
  ArrowRight,
  HeartHandshake,
  Utensils,
  Truck,
  Leaf,
  Users,
  Globe,
  Sprout,
  CheckCircle2,
  Quote
} from 'lucide-react';

import Button from '../components/Button';
import FoodCard from '../components/FoodCard';
import StatCard from '../components/StatCard';
import SectionHeading from '../components/SectionHeading';
import { foods } from '../data/sampleData';

export default function Home() {
  const steps = [
    {
      icon: Utensils,
      title: 'Donate Surplus Food',
      description: 'Restaurants, businesses and individuals share their surplus food.'
    },
    {
      icon: HeartHandshake,
      title: 'NGOs Connect',
      description: 'Registered NGOs identify suitable food donations.'
    },
    {
      icon: Truck,
      title: 'Food Gets Delivered',
      description: 'Food is collected and distributed to communities in need.'
    }
  ];

  const impact = [
    {
      icon: Leaf,
      title: 'Reduce Food Waste',
      description: 'Give surplus food another purpose instead of letting it go to waste.'
    },
    {
      icon: Users,
      title: 'Support Communities',
      description: 'Help connect vulnerable communities with available food.'
    },
    {
      icon: Globe,
      title: 'Protect Our Planet',
      description: 'Encourage more responsible food consumption and distribution.'
    }
  ];

  return (
    <>
      {/* HERO */}
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-content">
            <span className="eyebrow">
              <Sprout size={16} /> TOGETHER AGAINST FOOD WASTE
            </span>

            <h1>
              Good Food.
              <br />
              <span>Greater Purpose.</span>
            </h1>

            <p>
              Every day, perfectly good food goes to waste while
              millions need a meal. MealMitra connects food donors
              with NGOs to make sure good food finds its way to
              those who need it.
            </p>

            <div className="hero-buttons">
              <Button to="/register">
                Donate Food <ArrowRight size={18} />
              </Button>
              <Button to="/register" variant="outline">
                Join as NGO
              </Button>
            </div>

            <div className="hero-trust">
              <HeartHandshake size={20} />
              <span>Small acts. Meaningful impact.</span>
            </div>
          </div>

          <div className="hero-visual">
            <img
              src="https://images.unsplash.com/photo-1547592180-85f173990554?w=1100"
              alt="A nutritious meal made with fresh ingredients"
            />
            <div className="floating-card">
              <div className="floating-icon">
                <HeartHandshake />
              </div>
              <div>
                <strong>Every meal matters</strong>
                <p>Food deserves a second chance.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* INTRODUCTION */}
      <section className="section about" id="about">
        <div className="container about-grid">
          <div className="about-image">
            <img
              src="https://images.unsplash.com/photo-1593113598332-cd288d649433?w=900"
              alt="Community food distribution"
              loading="lazy"
            />
          </div>

          <div>
            <SectionHeading
              center={false}
              eyebrow="WHY MEALMITRA?"
              title="Turning surplus into something meaningful."
              description="MealMitra is designed to bridge the gap between food surplus and food insecurity."
            />

            <p className="body-copy">
              We provide a platform where food donors can share
              surplus food and NGOs can discover opportunities
              to collect and distribute it responsibly.
            </p>

            <div className="check-list">
              <p><CheckCircle2 /> Reduce avoidable food waste</p>
              <p><CheckCircle2 /> Connect donors and NGOs</p>
              <p><CheckCircle2 /> Encourage community participation</p>
            </div>

            <Button href="#how-it-works" variant="outline">
              Discover How It Works <ArrowRight size={17} />
            </Button>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="section how-section" id="how-it-works">
        <div className="container">
          <SectionHeading
            eyebrow="SIMPLE PROCESS"
            title="How MealMitra Works"
            description="Three simple steps to give surplus food a greater purpose."
          />

          <div className="steps-grid">
            {steps.map((step, index) => (
              <div className="step-card" key={step.title}>
                <span className="step-number">0{index + 1}</span>
                <div className="step-icon">
                  <step.icon size={30} />
                </div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* DONOR AND NGO */}
      <section className="section join-section">
        <div className="container join-grid">
          <div className="join-card donor-card">
            <div className="join-icon"><Utensils /></div>
            <span className="eyebrow">FOR FOOD DONORS</span>
            <h2>Have extra food? Make it count.</h2>
            <p>
              Restaurants, hotels, caterers and individuals
              can help ensure surplus food reaches the right people.
            </p>
            <Button to="/register">
              Become a Donor <ArrowRight size={17} />
            </Button>
          </div>

          <div className="join-card ngo-card">
            <div className="join-icon"><HeartHandshake /></div>
            <span className="eyebrow">FOR NGOs</span>
            <h2>Turn food donations into hope.</h2>
            <p>
              Connect with donors, discover available food
              and help distribute it to communities in need.
            </p>
            <Button to="/register" variant="light">
              Join as NGO <ArrowRight size={17} />
            </Button>
          </div>
        </div>
      </section>

      {/* SAMPLE DONATIONS */}
      <section className="section donations-section" id="donations">
        <div className="container">
          <SectionHeading
            eyebrow="FOOD THAT CAN MAKE A DIFFERENCE"
            title="Explore Food Donations"
            description="A preview of the kinds of food listings MealMitra will support."
          />

          <div className="food-grid">
            {foods.map(food => (
              <FoodCard key={food.id} food={food} />
            ))}
          </div>

          <p className="sample-note">
            These are illustrative examples. Live donation listings
            will be connected in a future development phase.
          </p>
        </div>
      </section>

      {/* STATISTICS */}
      <section className="stats-section">
        <div className="container">
          <SectionHeading
            eyebrow="OUR VISION"
            title="Every action creates impact."
            description="Our goal is to build a community where surplus food finds a purpose."
          />

          <div className="stats-grid">
            <StatCard icon={Utensils} value="Growing" label="Food Rescue Network" />
            <StatCard icon={HeartHandshake} value="Together" label="Donors and NGOs" />
            <StatCard icon={Users} value="Stronger" label="Community Connections" />
            <StatCard icon={Leaf} value="Greener" label="Food Future" />
          </div>
        </div>
      </section>

      {/* IMPACT */}
      <section className="section impact-section" id="impact">
        <div className="container">
          <SectionHeading
            eyebrow="OUR PURPOSE"
            title="More than food. It's about people."
            description="A shared mission to build a more sustainable and compassionate food ecosystem."
          />

          <div className="impact-grid">
            {impact.map(item => (
              <div className="impact-card" key={item.title}>
                <item.icon size={35} />
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-label="Impact transparency">
        <div className="container">
          <a className="text-link" href="/transparency">View public impact transparency ↗</a>
        </div>
      </section>

      {/* TESTIMONIALS */}
      <section className="section testimonial-section">
        <div className="container">
          <SectionHeading
            eyebrow="THE SPIRIT OF MEALMITRA"
            title="A community built on kindness."
            description="Food rescue works best when people work together."
          />

          <div className="testimonial-card">
            <Quote size={35} />
            <blockquote>
              Imagine a world where no good food goes to waste
              and more people have access to a nutritious meal.
              That is the future we want to build together.
            </blockquote>
            <div className="testimonial-author">
              <div className="author-avatar">M</div>
              <div>
                <strong>The MealMitra Mission</strong>
                <p>Our shared vision</p>
              </div>
            </div>
            <p className="sample-note">
              Mission statement, not a customer testimonial.
            </p>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="final-cta">
        <div className="container cta-content">
          <h2>Be someone's reason to smile today.</h2>
          <p>
            Join the MealMitra community and help give surplus
            food a greater purpose.
          </p>
          <Button to="/register" variant="light">
            Get Started <ArrowRight size={18} />
          </Button>
        </div>
      </section>
    </>
  );
}