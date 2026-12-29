import { useState, type ComponentProps } from 'react';
import type {
  AchievementItem, EducationRecordItem, ExperienceItem, LanguageSkillItem, PersonalProfile,
} from '@/lib/vault-client';

export function known(value: string) {
  return value === 'Unknown' ? '' : value;
}

function Field({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  return <label>{label}{props.required && <span aria-hidden="true" className="required-mark"> *</span>}
    <input {...props} />
  </label>;
}

export function PersonalFields({ profile: p }: { profile: PersonalProfile }) {
  return <>
    <h2>Personal details</h2>
    <p>Use the name on your official documents. * Required fields.</p>
    <div className="profile-grid">
      <Field label="First name" name="firstName" autoComplete="given-name" defaultValue={p.firstName} maxLength={100} required />
      <Field label="Middle name" name="middleName" autoComplete="additional-name" defaultValue={p.middleName ?? ''} maxLength={100} />
      <Field label="Last name" name="lastName" autoComplete="family-name" defaultValue={p.lastName} maxLength={100} required />
      <Field label="Date of birth" name="dateOfBirth" type="date" autoComplete="bday" defaultValue={p.dateOfBirth?.slice(0, 10)} required={!!p.dateOfBirth} />
      <label>Gender<select name="gender" defaultValue={p.gender ?? ''}>
        <option value="">Select gender</option><option value="FEMALE">Female</option>
        <option value="MALE">Male</option><option value="OTHER">Other</option>
        <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
      </select></label>
      <Field label="Nationality" name="nationality" minLength={2} maxLength={100} defaultValue={known(p.nationality)} required={!!known(p.nationality)} />
    </div>
    <h3>Location and contact</h3>
    <div className="profile-grid pairs">
      <Field label="Country of residence" name="residenceCountry" autoComplete="country-name" minLength={2} maxLength={100} defaultValue={known(p.residenceCountry)} required={!!known(p.residenceCountry)} />
      <Field label="City" name="city" autoComplete="address-level2" maxLength={100} defaultValue={known(p.city)} required={!!known(p.city)} />
      <Field label="Phone number" name="phone" type="tel" autoComplete="tel" maxLength={30} defaultValue={p.phone ?? ''} />
      <Field label="Alternate email" name="altEmail" type="email" defaultValue={p.altEmail ?? ''} />
    </div>
    <h3>Financial need</h3>
    <label>Financial statement (optional)
      <textarea name="financialStatement" rows={4} maxLength={2000} defaultValue={p.financialStatement ?? ''}
        placeholder="Describe how funding would help you continue your studies." />
    </label>
  </>;
}

function Dates({ item }: { item?: EducationRecordItem | ExperienceItem }) {
  const [current, setCurrent] = useState(item?.isCurrent ?? false);
  const [start, setStart] = useState(item?.startDate.slice(0, 10) ?? '');
  return <>
    <Field label="Start date" name="startDate" type="date" required value={start} onChange={e => setStart(e.target.value)} />
    <Field label="End date" name="endDate" type="date" min={start} disabled={current} defaultValue={item?.endDate?.slice(0, 10)} />
    <label className="profile-check"><input name="isCurrent" type="checkbox" checked={current}
      onChange={e => setCurrent(e.target.checked)} />Still in progress</label>
  </>;
}

export function EducationFields({ item }: { item?: EducationRecordItem }) {
  const [scale, setScale] = useState(String(item ? item.maxGpa ?? '' : 4));
  return <>
    <Field label="Institution" name="institution" defaultValue={item?.institution} required minLength={2} maxLength={255} />
    <label>Education level<select name="level" defaultValue={item?.level ?? 'UNDERGRADUATE'}>
      <option value="HIGH_SCHOOL">High school</option><option value="UNDERGRADUATE">Undergraduate</option>
      <option value="POSTGRADUATE">Postgraduate</option><option value="DOCTORAL">Doctoral</option>
    </select></label>
    <Field label="Field of study" name="fieldOfStudy" defaultValue={item?.fieldOfStudy} required minLength={2} maxLength={255} />
    <Field label="Degree" name="degree" defaultValue={item?.degree ?? ''} maxLength={255} />
    <Field label="GPA" name="gpa" type="number" min={0} max={scale || 10} step="any" defaultValue={item?.gpa ?? ''} />
    <Field label="Maximum GPA" name="maxGpa" type="number" min={1} max={10} step="any" value={scale} onChange={e => setScale(e.target.value)} />
    <Dates item={item} />
  </>;
}

export function LanguageFields({ item }: { item?: LanguageSkillItem }) {
  const [native, setNative] = useState(item?.isNative ?? false);
  const [test, setTest] = useState<string>(item?.testType ?? 'NONE');
  return <>
    <Field label="Language" name="language" defaultValue={item?.language} required minLength={2} maxLength={100} />
    <Field label="Proficiency" name="proficiencyLevel" defaultValue={item?.proficiencyLevel ?? ''} maxLength={50} />
    <label>Language test<select name="testType" disabled={native} value={native ? 'NONE' : test} onChange={e => setTest(e.target.value)}>
      <option value="NONE">No test</option><option>IELTS</option><option>TOEFL</option>
      <option value="DUOLINGO">Duolingo</option><option value="OTHER">Other</option>
    </select></label>
    <Field label="Test score" name="testScore" disabled={native || test === 'NONE'} defaultValue={item?.testScore ?? ''} maxLength={50} />
    <label className="profile-check"><input type="checkbox" name="isNative" checked={native}
      onChange={e => setNative(e.target.checked)} />Native language</label>
  </>;
}

export function AwardFields({ item }: { item?: AchievementItem }) {
  return <>
    <Field label="Award title" name="title" defaultValue={item?.title} required minLength={2} maxLength={255} />
    <Field label="Issuer" name="issuer" defaultValue={item?.issuer ?? ''} maxLength={255} />
    <Field label="Date received" name="dateReceived" type="date" defaultValue={item?.dateReceived?.slice(0, 10)} />
    <label className="col-span-full">Description<textarea name="description" rows={3} defaultValue={item?.description ?? ''} maxLength={1000} /></label>
  </>;
}

export function ExperienceFields({ item }: { item?: ExperienceItem }) {
  return <>
    <Field label="Organization" name="organization" defaultValue={item?.organization} required minLength={2} maxLength={255} />
    <Field label="Role" name="roleTitle" defaultValue={item?.roleTitle} required minLength={2} maxLength={255} />
    <label className="col-span-full">Experience type<select name="type" defaultValue={item?.type}>
      <option value="WORK">Work</option><option value="VOLUNTEER">Volunteer</option>
      <option value="RESEARCH">Research</option><option value="LEADERSHIP">Leadership</option>
    </select></label>
    <Dates item={item} />
    <label className="col-span-full">Description<textarea name="description" rows={3} defaultValue={item?.description ?? ''} maxLength={2000} /></label>
  </>;
}
