// src/main.tsx
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// The user's text size, density and time zone, from the last visit, before anything is drawn
import "./theme/displayPreferences";
import "./index.css";
import "./styles/theme-tokens.css";
import "swiper/swiper-bundle.css";
import "flatpickr/dist/flatpickr.css";

import App from "./App";
import { AppWrapper } from "./components/common/PageMeta";
import { ThemeProvider } from "./context/ThemeContext";
import { AppMuiThemeProvider } from "./theme/AppMuiThemeProvider";
import { ProcessingProvider } from "@/hooks/useProcessingPlugins";
import "./r3f-jsx";
import { endSessionIfBrowserWasClosed } from "./api/auth";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

// A session not to be kept ends with the browser: checked before any page asks for data
void endSessionIfBrowserWasClosed().catch(() => undefined).finally(() => createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <ProcessingProvider>
      <ThemeProvider>
        <AppMuiThemeProvider>
          <AppWrapper>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </AppWrapper>
        </AppMuiThemeProvider>
      </ThemeProvider>
    </ProcessingProvider>
  </QueryClientProvider>
));
