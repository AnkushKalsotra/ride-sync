import * as Haptics from 'expo-haptics';

// Small taps you can feel. Phones without haptics just skip them.
const ignore = () => {};
export const tap = () => void Haptics.selectionAsync().catch(ignore);
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(ignore);
export const failure = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(ignore);
