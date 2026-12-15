import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { useTheme } from './theme';

export function Transition({ children, fill = false }: { children: ReactNode; fill?: boolean }) {
  const { styles, reduceMotion, screenReader } = useTheme();
  const progress = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useLayoutEffect(() => {
    if (!first.current || reduceMotion || screenReader) {
      first.current = false;
      progress.setValue(1);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 165, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    progress.setValue(0);
    animation.start();
    return () => animation.stop();
  }, [progress, reduceMotion, screenReader]);
  return <Animated.View style={[fill && styles.grow, {
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) }],
  }]}>{children}</Animated.View>;
}
