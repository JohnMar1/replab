export const catalog = Object.freeze({
  bench: { name: "Barbell bench press", equipment: "Barbell", metric: "load", convention: "total" },
  squat: { name: "Barbell back squat", equipment: "Barbell", metric: "load", convention: "total" },
  row: { name: "Barbell row", equipment: "Barbell", metric: "load", convention: "total" },
  pullup: { name: "Pull-up", equipment: "Pull-up bar", metric: "reps", convention: null },
});

export const starterRoutine = {
  title: "Full body",
  exercises: [
    { exerciseId: "squat", sets: 3, minReps: 5, maxReps: 8 },
    { exerciseId: "bench", sets: 3, minReps: 5, maxReps: 8 },
    { exerciseId: "row", sets: 3, minReps: 8, maxReps: 12 },
  ],
};
