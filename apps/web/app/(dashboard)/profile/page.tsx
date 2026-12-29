'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Award, Briefcase, GraduationCap, Languages, UserRound } from 'lucide-react';
import {
  achievementSchema, educationRecordSchema, experienceSchema, languageSkillSchema, updateProfileSchema,
} from '@scholaris/validation';
import {
  achievements, education, experiences, getFullProfile, languages, updateProfile,
  type FullApplicantProfile, type PersonalProfile,
} from '@/lib/vault-client';
import { AwardFields, EducationFields, ExperienceFields, known, LanguageFields, PersonalFields } from './fields';
import { formError, message, RecordSection, values } from './editor';
import './profile.css';

const sections = [
  ['profile', 'Personal details', UserRound],
  ['education', 'Education', GraduationCap],
  ['languages', 'Languages', Languages],
  ['achievements', 'Awards', Award],
  ['experiences', 'Experience', Briefcase],
] as const;
type Section = typeof sections[number][0];

function Personal({ profile, change }: { profile: PersonalProfile; change: (p: PersonalProfile) => void }) {
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setError('');
    try {
      const fields = values(form);
      for (const key of ['nationality', 'residenceCountry', 'city'] as const) {
        if (!fields[key] && !known(profile[key])) delete fields[key];
      }
      const updated = await updateProfile(updateProfileSchema.parse(fields));
      change(updated);
      setRevision(n => n + 1);
      setSaved(true);
      setDirty(false);
    } catch (err) {
      setError(formError(err, form));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={submit} onChange={() => { setDirty(true); setSaved(false); setError(''); }}>
      <fieldset disabled={saving} key={revision}>
        <PersonalFields profile={profile} />
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="profile-actions">
        <button className="profile-primary" disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save changes'}</button>
        <span role="status">{saved ? 'Profile saved.' : dirty ? 'Unsaved changes' : ''}</span>
      </div>
    </form>
  );
}

export default function ApplicantProfilePage() {
  const [data, setData] = useState<FullApplicantProfile>();
  const [error, setError] = useState('');
  const [section, setSection] = useState<Section>('profile');
  async function load() {
    setError('');
    try {
      const result = await getFullProfile();
      if (!result.profile) throw new Error('Your profile could not be found. Please contact support.');
      setData(result);
    } catch (err) {
      setError(message(err));
    }
  }
  useEffect(() => { void load(); }, []);
  if (error) return <div role="alert">{error} <button className="orbit-link" onClick={load}>Try again</button></div>;
  if (!data?.profile) return <p role="status">Loading your profile…</p>;

  const p = data.profile;
  const gaps: [Section, string, string?][] = [];
  if (!known(p.nationality)) gaps.push(['profile', 'Nationality', 'nationality']);
  if (!p.dateOfBirth) gaps.push(['profile', 'Date of birth', 'dateOfBirth']);
  if (!data.education.length) gaps.push(['education', 'Education history']);
  else if (data.education.every(e => e.gpa == null)) gaps.push(['education', 'GPA']);
  if (!data.languages.length) gaps.push(['languages', 'Language skills']);

  function choose(next: Section, field?: string) {
    setSection(next);
    requestAnimationFrame(() => {
      const panel = document.getElementById('profile-' + next);
      const target = field ? panel?.querySelector<HTMLInputElement>(`[name="${field}"]`) : panel;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  }

  return (
    <div className="profile-workspace">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-[-.04em]">Student profile</h1>
          <p className="mt-3 sm:text-lg">Keep your details up to date for eligibility checks and applications.</p>
        </div>
        <Link href="/documents" className="orbit-link">My documents <ArrowRight size={18} /></Link>
      </header>
      <div className="mt-8 grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10">
        <aside>
          <nav aria-label="Profile sections">
            {sections.map(([key, label, Icon]) => (
              <button key={key} aria-current={section === key ? 'true' : undefined}
                aria-controls={'profile-' + key} onClick={() => choose(key)}>
                <Icon size={19} />{label}{key !== 'profile' && <span>{data[key].length}</span>}
              </button>
            ))}
          </nav>
          {!!gaps.length && <div className="profile-gaps">
            <strong>Missing details</strong>
            <p>Some scholarships check these details. Add what applies to you.</p>
            <div className="flex flex-wrap lg:flex-col items-start gap-x-4">
              {gaps.map(([key, label, field]) => <button key={label} onClick={() => choose(key, field)}>{label} <ArrowRight size={15} /></button>)}
            </div>
          </div>}
        </aside>
        <div className="profile-panel">
          <section id="profile-profile" tabIndex={-1} hidden={section !== 'profile'}>
            <Personal profile={p} change={profile => setData(prev => prev && { ...prev, profile })} />
          </section>
          <section id="profile-education" tabIndex={-1} hidden={section !== 'education'}>
            <RecordSection title="Education" singular="education record" items={data.education} Fields={EducationFields}
              help="Include your field of study, GPA and grading scale so Scholaris can compare academic requirements."
              change={education => setData(prev => prev && { ...prev, education })}
              save={(input, id) => education.save(educationRecordSchema.parse(input), id)} remove={education.remove}
              name={e => e.institution} summary={e => [e.fieldOfStudy, e.degree, e.gpa != null ? `GPA ${e.gpa}${e.maxGpa ? ' / ' + e.maxGpa : ''}` : 'GPA missing'].filter(Boolean).join(' · ')} />
          </section>
          <section id="profile-languages" tabIndex={-1} hidden={section !== 'languages'}>
            <RecordSection title="Languages" singular="language" items={data.languages} Fields={LanguageFields}
              help="Add languages you speak and any test scores you want to use for eligibility checks."
              change={languages => setData(prev => prev && { ...prev, languages })}
              save={(input, id) => languages.save(languageSkillSchema.parse(input), id)} remove={languages.remove}
              name={l => l.language} summary={l => [l.isNative && 'Native', l.proficiencyLevel, l.testType !== 'NONE' && l.testType, l.testScore].filter(Boolean).join(' · ')} />
          </section>
          <section id="profile-achievements" tabIndex={-1} hidden={section !== 'achievements'}>
            <RecordSection title="Awards" singular="award" items={data.achievements} Fields={AwardFields}
              help="Include academic prizes, honors and other recognition."
              change={achievements => setData(prev => prev && { ...prev, achievements })}
              save={(input, id) => achievements.save(achievementSchema.parse(input), id)} remove={achievements.remove}
              name={a => a.title} summary={a => [a.issuer, a.dateReceived?.slice(0, 10)].filter(Boolean).join(' · ')} />
          </section>
          <section id="profile-experiences" tabIndex={-1} hidden={section !== 'experiences'}>
            <RecordSection title="Experience" singular="experience" items={data.experiences} Fields={ExperienceFields}
              help="Describe your work, volunteering, research and leadership roles."
              change={experiences => setData(prev => prev && { ...prev, experiences })}
              save={(input, id) => experiences.save(experienceSchema.parse(input), id)} remove={experiences.remove}
              name={e => e.roleTitle} summary={e => [e.organization, e.startDate.slice(0, 4), e.isCurrent ? 'Present' : e.endDate?.slice(0, 4)].filter(Boolean).join(' · ')} />
          </section>
        </div>
      </div>
    </div>
  );
}
