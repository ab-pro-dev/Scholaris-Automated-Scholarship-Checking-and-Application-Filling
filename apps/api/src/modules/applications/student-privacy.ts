/** Mask known identifiers if repeated in a student's free-text instructions. */
export function studentReplacements(profile: {
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  address: string | null;
  dateOfBirth: Date | null;
} | null) {
  const values = [profile?.fullName, profile?.firstName, profile?.lastName,
    profile?.address, profile?.dateOfBirth?.toISOString().slice(0, 10)];
  return Object.fromEntries(values.flatMap((value, i) => value?.trim()
    ? [[value.trim(), `[STUDENT_${i + 1}]`]] : []));
}
