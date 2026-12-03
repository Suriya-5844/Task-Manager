import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, CircleCheck, Layers3, LoaderCircle, LockKeyhole, Mail, Sparkles } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabase';

type Mode = 'login' | 'register' | 'reset' | 'recovery';

export default function AuthPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const { signIn, signUp, resetPassword, updatePassword, recovery } = useAuth();
  const navigate = useNavigate();
  useEffect(() => { if (recovery) setMode('recovery'); }, [recovery]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'recovery') {
        if (password !== confirmPassword) throw new Error('Your passwords do not match.');
        await updatePassword(password);
        setNotice('Password updated. You can continue to your workspace.');
        navigate('/app/dashboard');
        return;
      } else if (mode === 'register') await signUp(name, email, password);
      else if (mode === 'reset') {
        await resetPassword(email);
        setNotice('Password reset link sent. Check your inbox.');
        setBusy(false);
        return;
      } else await signIn(email, password);
      navigate('/app/dashboard');
    } catch (reason) {
      if (mode === 'register' && reason instanceof Error && reason.message.startsWith('Check your email')) setNotice(reason.message);
      else setError(reason instanceof Error ? reason.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  }

  const registering = mode === 'register';
  return (
    <main className="auth-page">
      <section className="auth-aside">
        <Link to="/" className="brand auth-brand"><span className="brand-mark"><Layers3 size={20} /></span>taskflow</Link>
        <div className="auth-story">
          <div className="story-orb orb-one" /><div className="story-orb orb-two" />
          <span className="eyebrow"><Sparkles size={14} /> YOUR WORK, IN FLOW</span>
          <h1>Make room for<br /><span>what matters.</span></h1>
          <p>One calm place to plan your day, keep projects moving, and finish what you start.</p>
          <div className="story-check"><CircleCheck size={18} /> A little more focus, every day</div>
          <div className="story-check"><CircleCheck size={18} /> Your tasks, always in sync</div>
        </div>
        <div className="aside-foot">Thoughtfully made for your everyday work.</div>
      </section>
      <section className="auth-main">
        <Link to="/" className="brand mobile-brand"><span className="brand-mark"><Layers3 size={20} /></span>taskflow</Link>
        <div className="auth-card">
          <div className="auth-heading">
            <span className="auth-icon"><LockKeyhole size={20} /></span>
            <h2>{mode === 'recovery' ? 'Choose a new password' : mode === 'reset' ? 'Reset your password' : registering ? 'Create your account' : 'Welcome back'}</h2>
            <p>{mode === 'recovery' ? 'Make it strong, memorable, and uniquely yours.' : mode === 'reset' ? 'We’ll email you a link to get back in.' : registering ? 'Start making space for the work that matters.' : 'Sign in to pick up right where you left off.'}</p>
          </div>
          {!isSupabaseConfigured && <div className="inline-notice error-notice">Add your Supabase URL and anon key to <code>.env</code> to enable account access.</div>}
          {error && <div role="alert" className="inline-notice error-notice">{error}</div>}
          {notice && <div role="status" className="inline-notice success-notice">{notice}</div>}
          <form onSubmit={submit} className="auth-form">
            {registering && <label>Your name<input autoComplete="name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we call you?" /></label>}
            {mode !== 'recovery' && <label>Email address<span className="input-wrap"><Mail size={17} /><input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></span></label>}
            {!['reset'].includes(mode) && <label>{mode === 'recovery' ? 'New password' : 'Password'}<span className="input-wrap"><LockKeyhole size={17} /><input type="password" autoComplete={registering || mode === 'recovery' ? 'new-password' : 'current-password'} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder={registering || mode === 'recovery' ? 'At least 8 characters and a number' : 'Enter your password'} /></span></label>}
            {mode === 'recovery' && <label>Confirm new password<span className="input-wrap"><LockKeyhole size={17} /><input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your new password again" /></span></label>}
            {!registering && mode === 'login' && <button type="button" className="text-button forgot-link" onClick={() => { setMode('reset'); setError(''); setNotice(''); }}>Forgot password?</button>}
            <button disabled={busy || !isSupabaseConfigured} className="button button-primary auth-submit">{busy ? <LoaderCircle className="spin" size={18} /> : <>{mode === 'reset' ? 'Send reset link' : mode === 'recovery' ? 'Update password' : registering ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></>}</button>
          </form>
          <div className="auth-switch">
            {mode === 'reset' || mode === 'recovery' ? <button className="text-button" onClick={() => setMode('login')}>Back to sign in</button> : registering ? <>Already have an account? <button className="text-button" onClick={() => setMode('login')}>Sign in</button></> : <>New to TaskFlow? <button className="text-button" onClick={() => setMode('register')}>Create an account</button></>}
          </div>
          {registering && <div className="auth-points"><span><Check size={14} /> Free forever</span><span><Check size={14} /> Your data stays yours</span></div>}
        </div>
        <p className="auth-legal">By continuing, you agree to keep your work wonderfully organized.</p>
      </section>
    </main>
  );
}
