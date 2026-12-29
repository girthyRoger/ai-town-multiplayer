import React from 'react';
import ReactDOM from 'react-dom/client';
import Home from './App.tsx';
import './index.css';
import 'uplot/dist/uPlot.min.css';
import 'react-toastify/dist/ReactToastify.css';
import { Boundary, PageStopped } from './components/Boundary.tsx';
import ConvexClientProvider from './components/ConvexClientProvider.tsx';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Boundary of="The page" instead={<PageStopped />}>
      <ConvexClientProvider>
        <Home />
      </ConvexClientProvider>
    </Boundary>
  </React.StrictMode>,
);
