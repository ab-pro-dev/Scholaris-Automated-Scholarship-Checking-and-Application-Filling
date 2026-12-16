'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  Briefcase,
  CheckCircle2,
  GraduationCap,
  Languages,
  Loader2,
  Plus,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import {
  createAchievement,
  createEducation,
  createExperience,
  createLanguage,
  deleteAchievement,
  deleteEducation,
  deleteExperience,
  deleteLanguage,
  EducationLevel,
  ExperienceType,
  FullApplicantProfile,
  GenderOption,
  getFullProfile,
  LanguageTestType,
  updateProfile,
} from '@/lib/vault-client';

type ProfileTab = 'personal' | 'education' | 'languages' | 'experience';

const TABS: Array<{ id: ProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'personal', label: 'Personal & Identity', icon: UserCircle2 },
  { id: 'education', label: 'Education', icon: GraduationCap },
  { id: 'languages', label: 'Languages', icon: Languages },
  { id: 'experience', label: 'Awards & Experience', icon: Briefcase },
];

const inputClass =
  'w-full min-h-[42px] px-3 rounded-md border border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]';

const labelClass = 'block text-xs font-mono font-semibold text-[var(--ink-2)] mb-1';

export default function ApplicantProfilePage() {
  const [activeTab, setActiveTab] = useState<ProfileTab>('personal');
  const [profile, setProfile] = useState<FullApplicantProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // Personal form state
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<GenderOption | ''>('');
  const [nationality, setNationality] = useState('');
  const [residenceCountry, setResidenceCountry] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [altEmail, setAltEmail] = useState('');
  const [financialStatement, setFinancialStatement] = useState('');

  // Education form state
  const [eduLevel, setEduLevel] = useState<EducationLevel>('UNDERGRADUATE');
  const [eduInstitution, setEduInstitution] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');
  const [eduStartDate, setEduStartDate] = useState('');
  const [eduEndDate, setEduEndDate] = useState('');
  const [eduCurrent, setEduCurrent] = useState(false);
  const [eduGpa, setEduGpa] = useState('');
  const [eduMaxGpa, setEduMaxGpa] = useState('4.0');

  // Language form state
  const [langName, setLangName] = useState('');
  const [langNative, setLangNative] = useState(false);
  const [langLevel, setLangLevel] = useState('');
  const [langTestType, setLangTestType] = useState<LanguageTestType>('IELTS');
  const [langScore, setLangScore] = useState('');

  // Achievement form state
  const [achTitle, setAchTitle] = useState('');
  const [achIssuer, setAchIssuer] = useState('');
  const [achDate, setAchDate] = useState('');
  const [achDesc, setAchDesc] = useState('');

  // Experience form state
  const [expType, setExpType] = useState<ExperienceType>('WORK');
  const [expOrg, setExpOrg] = useState('');
  const [expRole, setExpRole] = useState('');
  const [expStart, setExpStart] = useState('');
  const [expEnd, setExpEnd] = useState('');
  const [expCurrent, setExpCurrent] = useState(false);
  const [expDesc, setExpDesc] = useState('');

  const syncPersonalFields = (p: FullApplicantProfile) => {
    setFirstName(p.firstName || '');
    setMiddleName(p.middleName || '');
    setLastName(p.lastName || '');
    setDateOfBirth(p.dateOfBirth ? p.dateOfBirth.slice(0, 10) : '');
    setGender(p.gender || '');
    setNationality(p.nationality === 'Unknown' ? '' : p.nationality || '');
    setResidenceCountry(
      p.residenceCountry === 'Unknown' ? '' : p.residenceCountry || ''
    );
    setCity(p.city === 'Unknown' ? '' : p.city || '');
    setPhone(p.phone || '');
    setAltEmail(p.altEmail || '');
    setFinancialStatement(p.financialStatement || '');
  };

  const loadProfile = async () => {
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await getFullProfile();
      setProfile(data);
      syncPersonalFields(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load applicant profile.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfile();
  }, []);

  const flashSuccess = (msg: string) => {
    setErrorMessage('');
    setStatusMessage(msg);
  };

  const handleSavePersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const updated = await updateProfile({
        firstName: firstName.trim(),
        middleName: middleName.trim() || null,
        lastName: lastName.trim(),
        dateOfBirth: dateOfBirth || null,
        gender: gender || null,
        nationality: nationality.trim() || undefined,
        residenceCountry: residenceCountry.trim() || undefined,
        city: city.trim() || undefined,
        phone: phone.trim() || null,
        altEmail: altEmail.trim() || null,
        financialStatement: financialStatement.trim() || null,
      });
      setProfile((prev) => (prev ? { ...prev, ...updated } : updated));
      flashSuccess('Applicant profile saved.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddEducation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await createEducation({
        level: eduLevel,
        institution: eduInstitution.trim(),
        degree: eduDegree.trim() || null,
        fieldOfStudy: eduField.trim(),
        startDate: eduStartDate,
        endDate: eduCurrent ? null : eduEndDate || null,
        isCurrent: eduCurrent,
        gpa: eduGpa ? Number(eduGpa) : null,
        maxGpa: eduMaxGpa ? Number(eduMaxGpa) : null,
      });
      setEduInstitution('');
      setEduDegree('');
      setEduField('');
      setEduStartDate('');
      setEduEndDate('');
      setEduGpa('');
      await loadProfile();
      flashSuccess('Education record added.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add education record.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddLanguage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await createLanguage({
        language: langName.trim(),
        isNative: langNative,
        proficiencyLevel: langLevel.trim() || null,
        testType: langNative ? 'NONE' : langTestType,
        testScore: langScore.trim() || null,
      });
      setLangName('');
      setLangLevel('');
      setLangScore('');
      setLangNative(false);
      await loadProfile();
      flashSuccess('Language proficiency added.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add language.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAchievement = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await createAchievement({
        title: achTitle.trim(),
        issuer: achIssuer.trim() || null,
        dateReceived: achDate || null,
        description: achDesc.trim() || null,
      });
      setAchTitle('');
      setAchIssuer('');
      setAchDate('');
      setAchDesc('');
      await loadProfile();
      flashSuccess('Achievement added.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add achievement.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddExperience = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await createExperience({
        type: expType,
        organization: expOrg.trim(),
        roleTitle: expRole.trim(),
        startDate: expStart,
        endDate: expCurrent ? null : expEnd || null,
        isCurrent: expCurrent,
        description: expDesc.trim() || null,
      });
      setExpOrg('');
      setExpRole('');
      setExpStart('');
      setExpEnd('');
      setExpDesc('');
      setExpCurrent(false);
      await loadProfile();
      flashSuccess('Experience added.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add experience.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (
    kind: 'education' | 'language' | 'achievement' | 'experience',
    id: string
  ) => {
    setSaving(true);
    setErrorMessage('');
    try {
      if (kind === 'education') await deleteEducation(id);
      if (kind === 'language') await deleteLanguage(id);
      if (kind === 'achievement') await deleteAchievement(id);
      if (kind === 'experience') await deleteExperience(id);
      await loadProfile();
      flashSuccess('Entry removed.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to remove entry.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-sm font-mono text-[var(--ink-muted)]">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
        Loading applicant profile…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[var(--border)]">
        <div className="space-y-1">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--accent-ink)]">
            Reusable Application Vault
          </p>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-[var(--ink)]">
            Applicant Profile
          </h1>
          <p className="text-sm text-[var(--ink-2)]">
            Store your verified background once so Scholaris can auto-fill scholarship forms accurately.
          </p>
        </div>

        <Link
          href="/documents"
          prefetch={false}
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)] transition-colors shrink-0"
        >
          Open Document Vault
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Profile sections">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              style={
                isActive
                  ? {
                      backgroundColor: 'var(--primary)',
                      color: 'var(--on-primary)',
                      borderColor: 'var(--primary)',
                    }
                  : {
                      backgroundColor: 'var(--surface)',
                      color: 'var(--ink-2)',
                      borderColor: 'var(--border)',
                    }
              }
              className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-md border text-xs sm:text-sm font-bold cursor-pointer transition-colors"
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <p className="rounded-md border border-emerald-600/40 bg-emerald-600/10 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          {statusMessage}
        </p>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="rounded-md border border-red-600/40 bg-red-600/10 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </p>
      )}

      {/* Tab 1: Personal & Identity */}
      {activeTab === 'personal' && (
        <form
          onSubmit={handleSavePersonal}
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
          className="rounded-lg border border-t-[3px] border-t-[var(--accent)] p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="p-first" className={labelClass}>
                First name
              </label>
              <input
                id="p-first"
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="p-middle" className={labelClass}>
                Middle name
              </label>
              <input
                id="p-middle"
                type="text"
                value={middleName}
                onChange={(e) => setMiddleName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="p-last" className={labelClass}>
                Last name
              </label>
              <input
                id="p-last"
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="p-dob" className={labelClass}>
                Date of birth
              </label>
              <input
                id="p-dob"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="p-gender" className={labelClass}>
                Gender
              </label>
              <select
                id="p-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption | '')}
                className={inputClass}
              >
                <option value="">Select…</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
                <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-phone" className={labelClass}>
                Phone number
              </label>
              <input
                id="p-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555 0100"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="p-nat" className={labelClass}>
                Nationality
              </label>
              <input
                id="p-nat"
                type="text"
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                placeholder="e.g., Ethiopian"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="p-res" className={labelClass}>
                Country of residence
              </label>
              <input
                id="p-res"
                type="text"
                value={residenceCountry}
                onChange={(e) => setResidenceCountry(e.target.value)}
                placeholder="e.g., Ethiopia"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="p-city" className={labelClass}>
                City
              </label>
              <input
                id="p-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Addis Ababa"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="p-alt-email" className={labelClass}>
                Alternate email (optional)
              </label>
              <input
                id="p-alt-email"
                type="email"
                value={altEmail}
                onChange={(e) => setAltEmail(e.target.value)}
                placeholder="alt@example.com"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="p-fin" className={labelClass}>
                Financial background note (optional)
              </label>
              <input
                id="p-fin"
                type="text"
                value={financialStatement}
                onChange={(e) => setFinancialStatement(e.target.value)}
                placeholder="Summary for need-based scholarships"
                className={inputClass}
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              style={{
                backgroundColor: 'var(--primary)',
                color: 'var(--on-primary)',
              }}
              className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-md text-sm font-bold cursor-pointer hover:opacity-90 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Applicant Profile'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 2: Education */}
      {activeTab === 'education' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddEducation}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
            className="rounded-lg border p-6 space-y-4"
          >
            <h2 className="font-serif text-lg font-bold text-[var(--ink)]">
              Add Education Record
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="edu-level" className={labelClass}>
                  Level
                </label>
                <select
                  id="edu-level"
                  value={eduLevel}
                  onChange={(e) => setEduLevel(e.target.value as EducationLevel)}
                  className={inputClass}
                >
                  <option value="HIGH_SCHOOL">High School</option>
                  <option value="UNDERGRADUATE">Undergraduate</option>
                  <option value="POSTGRADUATE">Postgraduate</option>
                  <option value="DOCTORAL">Doctoral</option>
                </select>
              </div>
              <div>
                <label htmlFor="edu-inst" className={labelClass}>
                  Institution
                </label>
                <input
                  id="edu-inst"
                  type="text"
                  required
                  value={eduInstitution}
                  onChange={(e) => setEduInstitution(e.target.value)}
                  placeholder="University or school name"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="edu-field" className={labelClass}>
                  Field of study
                </label>
                <input
                  id="edu-field"
                  type="text"
                  required
                  value={eduField}
                  onChange={(e) => setEduField(e.target.value)}
                  placeholder="e.g., Computer Science"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label htmlFor="edu-deg" className={labelClass}>
                  Degree (optional)
                </label>
                <input
                  id="edu-deg"
                  type="text"
                  value={eduDegree}
                  onChange={(e) => setEduDegree(e.target.value)}
                  placeholder="e.g., BSc"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="edu-start" className={labelClass}>
                  Start date
                </label>
                <input
                  id="edu-start"
                  type="date"
                  required
                  value={eduStartDate}
                  onChange={(e) => setEduStartDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="edu-end" className={labelClass}>
                  End date
                </label>
                <input
                  id="edu-end"
                  type="date"
                  disabled={eduCurrent}
                  value={eduEndDate}
                  onChange={(e) => setEduEndDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="edu-gpa" className={labelClass}>
                    GPA
                  </label>
                  <input
                    id="edu-gpa"
                    type="number"
                    step="0.01"
                    min="0"
                    max="10"
                    value={eduGpa}
                    onChange={(e) => setEduGpa(e.target.value)}
                    placeholder="3.85"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="edu-max" className={labelClass}>
                    Scale
                  </label>
                  <input
                    id="edu-max"
                    type="number"
                    step="0.1"
                    min="1"
                    max="10"
                    value={eduMaxGpa}
                    onChange={(e) => setEduMaxGpa(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={eduCurrent}
                  onChange={(e) => setEduCurrent(e.target.checked)}
                />
                Currently enrolled here
              </label>

              <button
                type="submit"
                disabled={saving}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-bold cursor-pointer hover:opacity-90"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Education
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {(profile?.educationRecords || []).map((item) => (
              <div
                key={item.id}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
                className="rounded-lg border p-4 flex items-center justify-between gap-4"
              >
                <div>
                  <p className="font-serif text-base font-bold text-[var(--ink)]">
                    {item.institution} · {item.fieldOfStudy}
                  </p>
                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    {item.level}
                    {item.degree ? ` · ${item.degree}` : ''}
                    {item.gpa != null ? ` · GPA ${item.gpa}/${item.maxGpa ?? 4}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete('education', item.id)}
                  aria-label={`Remove ${item.institution}`}
                  className="p-2 rounded-md border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Languages */}
      {activeTab === 'languages' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddLanguage}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
            className="rounded-lg border p-6 space-y-4"
          >
            <h2 className="font-serif text-lg font-bold text-[var(--ink)]">
              Add Language Proficiency
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <label htmlFor="lang-name" className={labelClass}>
                  Language
                </label>
                <input
                  id="lang-name"
                  type="text"
                  required
                  value={langName}
                  onChange={(e) => setLangName(e.target.value)}
                  placeholder="e.g., English"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="lang-level" className={labelClass}>
                  Proficiency
                </label>
                <input
                  id="lang-level"
                  type="text"
                  value={langLevel}
                  onChange={(e) => setLangLevel(e.target.value)}
                  placeholder="e.g., C1 / Fluent"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="lang-test" className={labelClass}>
                  Test type
                </label>
                <select
                  id="lang-test"
                  disabled={langNative}
                  value={langTestType}
                  onChange={(e) => setLangTestType(e.target.value as LanguageTestType)}
                  className={inputClass}
                >
                  <option value="IELTS">IELTS</option>
                  <option value="TOEFL">TOEFL</option>
                  <option value="DUOLINGO">Duolingo</option>
                  <option value="OTHER">Other</option>
                  <option value="NONE">None</option>
                </select>
              </div>
              <div>
                <label htmlFor="lang-score" className={labelClass}>
                  Score
                </label>
                <input
                  id="lang-score"
                  type="text"
                  disabled={langNative}
                  value={langScore}
                  onChange={(e) => setLangScore(e.target.value)}
                  placeholder="e.g., 7.5"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={langNative}
                  onChange={(e) => setLangNative(e.target.checked)}
                />
                Native speaker
              </label>
              <button
                type="submit"
                disabled={saving}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-bold cursor-pointer hover:opacity-90"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Language
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {(profile?.languageSkills || []).map((item) => (
              <div
                key={item.id}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
                className="rounded-lg border p-4 flex items-center justify-between gap-4"
              >
                <div>
                  <p className="font-serif text-base font-bold text-[var(--ink)]">
                    {item.language}
                  </p>
                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    {item.isNative
                      ? 'Native speaker'
                      : `${item.proficiencyLevel || 'Proficient'}${
                          item.testType && item.testType !== 'NONE'
                            ? ` · ${item.testType} ${item.testScore || ''}`
                            : ''
                        }`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete('language', item.id)}
                  aria-label={`Remove ${item.language}`}
                  className="p-2 rounded-md border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4: Achievements & Experience */}
      {activeTab === 'experience' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <form
              onSubmit={handleAddAchievement}
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
              className="rounded-lg border p-5 space-y-3"
            >
              <h2 className="font-serif text-lg font-bold text-[var(--ink)] flex items-center gap-2">
                <Award className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
                Add Award / Achievement
              </h2>
              <div>
                <label htmlFor="ach-title" className={labelClass}>
                  Title
                </label>
                <input
                  id="ach-title"
                  type="text"
                  required
                  value={achTitle}
                  onChange={(e) => setAchTitle(e.target.value)}
                  placeholder="e.g., Dean's Honors List"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ach-issuer" className={labelClass}>
                    Issuer
                  </label>
                  <input
                    id="ach-issuer"
                    type="text"
                    value={achIssuer}
                    onChange={(e) => setAchIssuer(e.target.value)}
                    placeholder="Organization"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="ach-date" className={labelClass}>
                    Date received
                  </label>
                  <input
                    id="ach-date"
                    type="date"
                    value={achDate}
                    onChange={(e) => setAchDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="ach-desc" className={labelClass}>
                  Summary (optional)
                </label>
                <input
                  id="ach-desc"
                  type="text"
                  value={achDesc}
                  onChange={(e) => setAchDesc(e.target.value)}
                  placeholder="Brief impact note"
                  className={inputClass}
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: 'var(--on-primary)',
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-bold cursor-pointer hover:opacity-90"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Award
              </button>
            </form>

            {(profile?.achievements || []).map((item) => (
              <div
                key={item.id}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
                className="rounded-lg border p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-serif text-base font-bold text-[var(--ink)]">
                    {item.title}
                  </p>
                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    {item.issuer || 'Award'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete('achievement', item.id)}
                  aria-label={`Remove ${item.title}`}
                  className="p-2 rounded-md border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-4">
            <form
              onSubmit={handleAddExperience}
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
              className="rounded-lg border p-5 space-y-3"
            >
              <h2 className="font-serif text-lg font-bold text-[var(--ink)] flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-[var(--accent-ink)]" aria-hidden="true" />
                Add Experience
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="exp-type" className={labelClass}>
                    Type
                  </label>
                  <select
                    id="exp-type"
                    value={expType}
                    onChange={(e) => setExpType(e.target.value as ExperienceType)}
                    className={inputClass}
                  >
                    <option value="WORK">Work</option>
                    <option value="RESEARCH">Research</option>
                    <option value="VOLUNTEER">Volunteer</option>
                    <option value="LEADERSHIP">Leadership</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-org" className={labelClass}>
                    Organization
                  </label>
                  <input
                    id="exp-org"
                    type="text"
                    required
                    value={expOrg}
                    onChange={(e) => setExpOrg(e.target.value)}
                    placeholder="Organization"
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="exp-role" className={labelClass}>
                  Role title
                </label>
                <input
                  id="exp-role"
                  type="text"
                  required
                  value={expRole}
                  onChange={(e) => setExpRole(e.target.value)}
                  placeholder="e.g., Research Assistant"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="exp-start" className={labelClass}>
                    Start date
                  </label>
                  <input
                    id="exp-start"
                    type="date"
                    required
                    value={expStart}
                    onChange={(e) => setExpStart(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="exp-end" className={labelClass}>
                    End date
                  </label>
                  <input
                    id="exp-end"
                    type="date"
                    disabled={expCurrent}
                    value={expEnd}
                    onChange={(e) => setExpEnd(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink-2)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={expCurrent}
                  onChange={(e) => setExpCurrent(e.target.checked)}
                />
                Current role
              </label>
              <div>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    backgroundColor: 'var(--primary)',
                    color: 'var(--on-primary)',
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-md text-xs font-bold cursor-pointer hover:opacity-90"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add Experience
                </button>
              </div>
            </form>

            {(profile?.experiences || []).map((item) => (
              <div
                key={item.id}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
                className="rounded-lg border p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-serif text-base font-bold text-[var(--ink)]">
                    {item.roleTitle} · {item.organization}
                  </p>
                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    {item.type}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete('experience', item.id)}
                  aria-label={`Remove ${item.roleTitle}`}
                  className="p-2 rounded-md border border-[var(--border)] text-[var(--ink-muted)] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
