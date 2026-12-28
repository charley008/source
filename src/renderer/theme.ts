import { defaultVariantColorsResolver, createTheme, MantineColorsTuple } from '@mantine/core';

const graphite: MantineColorsTuple = [
  '#fafafa', '#f2f2f2', '#e6e6e6', '#d4d4d4', '#a3a3a3',
  '#737373', '#525252', '#404040', '#292929', '#1b1b1b',
];

export const theme = createTheme({
  // 主色调
  primaryColor: 'brand',
  variantColorResolver: (input) => {
    const colors = defaultVariantColorsResolver(input);
    if (input.variant === 'filled' && (input.color ?? input.theme.primaryColor) === 'brand') {
      return { ...colors, color: 'var(--on-brand)' };
    }
    return colors;
  },
  black: '#1c2026',
  primaryShade: { light: 9, dark: 1 },
  
  // 字体
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontFamilyMonospace: 'Consolas, Monaco, "Courier New", monospace',
  
  // 圆角
  radius: {
    xs: '0.25rem',
    sm: '0.375rem',
    md: '0.5rem',
    lg: '0.75rem',
    xl: '1rem',
  },
  
  // 间距
  spacing: {
    xs: '0.5rem',
    sm: '0.75rem',
    md: '1rem',
    lg: '1.25rem',
    xl: '1.5rem',
  },
  
  // 组件默认属性
  components: {
    Button: {
      defaultProps: {
        size: 'sm',
        radius: 'md',
      },
    },
    TextInput: {
      defaultProps: {
        size: 'sm',
        radius: 'md',
      },
    },
    Select: {
      defaultProps: {
        size: 'sm',
        radius: 'md',
      },
    },
    Badge: {
      defaultProps: {
        size: 'sm',
        radius: 'md',
      },
    },
    ActionIcon: {
      defaultProps: {
        size: 'sm',
        radius: 'md',
        variant: 'subtle',
      },
    },
    Tabs: {
      defaultProps: {
        radius: 'md',
      },
    },
    Paper: {
      defaultProps: {
        radius: 'md',
      },
    },
    ScrollArea: {
      defaultProps: {
        scrollbarSize: 8,
      },
    },
  },
  
  // 其他配置
  cursorType: 'pointer',
  focusRing: 'auto',
  respectReducedMotion: true,
  
  // 自定义颜色
  colors: {
    brand: graphite,
    gray: [
      '#fafbfc', '#f4f6f8', '#eef0f3', '#e6e9ed', '#d7dce2',
      '#9ca4af', '#667180', '#495363', '#303947', '#1d2530',
    ],
    dark: [
      '#efefef', '#d6d6d6', '#aaa', '#858585', '#393939',
      '#323232', '#292929', '#202020', '#191919', '#131313',
    ],
  },
});
