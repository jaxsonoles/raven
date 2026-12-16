import { useRouter } from 'expo-router';

import { ExercisePicker } from '@/ui/exercise-picker';
import { Screen } from '@/ui/kit';

export default function Exercises() {
  const router = useRouter();
  return (
    <Screen>
      <ExercisePicker onPick={(e) => router.push(`/exercise/${e.id}`)} />
    </Screen>
  );
}
