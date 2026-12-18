import { Route, Routes } from 'react-router-dom';
import { Landing } from './pages/Landing';
import { NotFound } from './pages/NotFound';
import { StyleGuide } from './pages/StyleGuide';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/styleguide" element={<StyleGuide />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
