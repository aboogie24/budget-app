import React, { createContext, useState, useContext, ReactNode, useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Theme, getTheme } from './theme';
import { paperScheme, setPaperScheme } from './paperScheme';

type ThemeContextType = {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  themeValues: ReturnType<typeof getTheme>;
};

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const systemTheme = useColorScheme() as Theme | null;
  const [theme, setThemeState] = useState<Theme>(Platform.OS === 'web' ? paperScheme : 'dark');
  const [loading, setLoading] = useState(true);

  // Load theme preference from storage
  useEffect(() => {
    const loadTheme = async () => {
      try {
        // The web scheme is already decided, from the same saved choice (utils/paperScheme.ts).
        if (Platform.OS === 'web') return;
        const savedTheme = await AsyncStorage.getItem('coupleflow_theme');
        if (savedTheme === 'light' || savedTheme === 'dark') {
          setThemeState(savedTheme);
        } else if (systemTheme) {
          setThemeState(systemTheme);
        }
      } catch (error) {
        console.warn('Failed to load theme preference:', error);
      } finally {
        setLoading(false);
      }
    };

    loadTheme();
  }, [systemTheme]);

  const setTheme = (newTheme: Theme) => {
    if (Platform.OS === 'web') {
      // Web styles are built once per page load: save the choice and reload in it.
      setPaperScheme(newTheme);
      return;
    }
    setThemeState(newTheme);
    AsyncStorage.setItem('coupleflow_theme', newTheme).catch((error) => {
      console.warn('Failed to save theme preference:', error);
    });
  };

  const toggleTheme = () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
  };

  if (loading) {
    return null;
  }

  return (
    <ThemeContext.Provider
      value={{
        theme,
        toggleTheme,
        setTheme,
        themeValues: getTheme(theme),
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
