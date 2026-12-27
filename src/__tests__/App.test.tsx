import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import App from '../renderer/App';

HTMLElement.prototype.scrollIntoView = () => {};
Object.assign(window, {
  matchMedia: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }),
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
});
localStorage.setItem('app-tour-completed', 'true');
describe('App', () => {
  it('should render', () => {
    expect(render(<App />)).toBeTruthy();
  });
});
