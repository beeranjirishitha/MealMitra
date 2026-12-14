import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X, Leaf } from 'lucide-react';
import Button from './Button';

export default function Navbar() {
  const [open, setOpen] = useState(false);

  const closeMenu = () => setOpen(false);

  return (
    <header className="navbar">
      <div className="container nav-inner">
        <Link to="/" className="logo" onClick={closeMenu}>
          <span className="logo-icon"><Leaf size={23} /></span>
          Meal<span>Mitra</span>
        </Link>

        <button
          className="menu-toggle"
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Close navigation' : 'Open navigation'}
          aria-expanded={open}
        >
          {open ? <X /> : <Menu />}
        </button>

        <nav className={open ? 'nav-links active' : 'nav-links'}>
          <a href="#about" onClick={closeMenu}>About</a>
          <a href="#how-it-works" onClick={closeMenu}>How It Works</a>
          <a href="#donations" onClick={closeMenu}>Food Donations</a>
          <a href="#impact" onClick={closeMenu}>Our Impact</a>
        </nav>

        <div className="nav-actions">
          <Button to="/register" variant="outline">Join Us</Button>
          <Button to="/login">Login</Button>
        </div>
      </div>
    </header>
  );
}