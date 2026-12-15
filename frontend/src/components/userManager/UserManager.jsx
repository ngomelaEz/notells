import { useState, useEffect, useCallback } from "react";
import { User, Mail, Image as ImageIcon } from "lucide-react";
import Header from "./Header";
import Stepper from "./Stepper";
import Navigation from "./Navigation";
import StatusToast from "./StatusToast";
import FormSection from "./common/FormSection";
import FloatingInput from "./common/FloatingInput";
import FloatingTextarea from "./common/FloatingTextarea";
import UploadZone from "./common/UploadZone";
import { useUser } from "../../hooks/useUser";
import { getFileUrl } from "../../utils/api";

const steps = [
  { id: 1, title: "Profile", icon: User },
  { id: 2, title: "Contact & Location", icon: Mail },
];
const initialForm = { username: "", email: "", phone: "", bio: "", city: "", country: "" };

export default function UserManage() {
  const { user, loading, updateProfile, updateProfilePicture, updateCoverPicture } = useUser();
  const [currentStep, setCurrentStep] = useState(1);
  const [form, setForm] = useState(initialForm);
  const [avatar, setAvatar] = useState(null);
  const [cover, setCover] = useState(null);
  const [toast, setToast] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setForm((previous) => ({ ...previous, username: user.username ?? "", email: user.email ?? "", bio: user.bio ?? "", city: user.city ?? "", country: user.country ?? "" }));
    setAvatar(user.profilePicture ?? null);
    setCover(user.coverPicture ?? null);
  }, [user]);

  const updateField = useCallback((field, value) => setForm((previous) => ({ ...previous, [field]: value })), []);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true); setToast(null);
    try {
      if (avatar instanceof File) await updateProfilePicture(avatar);
      else if (avatar?.file instanceof File) await updateProfilePicture(avatar.file);
      if (cover instanceof File) await updateCoverPicture(cover);
      else if (cover?.file instanceof File) await updateCoverPicture(cover.file);
      await updateProfile({ username: form.username, email: form.email, bio: form.bio, city: form.city, country: form.country });
      setToast({ type: "success", message: "Profile updated successfully" });
    } catch (error) {
      setToast({ type: "error", message: error.response?.data?.message ?? error.message ?? "Unable to update profile" });
    } finally { setSaving(false); }
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-linear-to-br from-slate-100 via-white to-indigo-100"><div className="text-slate-600 font-medium animate-pulse">Loading profile settings...</div></div>;

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return <FormSection icon={User} title="Personal Information" description="Update your profile details, avatar and cover image.">
          <FloatingInput label="Username" value={form.username} onChange={(e) => updateField("username", e.target.value)} />
          <FloatingTextarea label="Bio" value={form.bio} onChange={(e) => updateField("bio", e.target.value)} />
          <div className="grid gap-5 md:grid-cols-2">
            <UploadZone avatar value={avatar} onChange={setAvatar} label="Profile Picture" />
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700"><ImageIcon size={16} /> Cover Image</div>
              <UploadZone value={cover} onChange={setCover} label="Cover Image" />
            </div>
          </div>
        </FormSection>;
      case 2:
        return <FormSection icon={Mail} title="Contact & Location" description="Manage your contact information.">
          <FloatingInput label="Email Address" type="email" value={form.email} onChange={(e) => updateField("email", e.target.value)} />
          <FloatingInput label="City" value={form.city} onChange={(e) => updateField("city", e.target.value)} />
          <FloatingInput label="Country" value={form.country} onChange={(e) => updateField("country", e.target.value)} />
        </FormSection>;
      default: return null;
    }
  };

  return <div className="notell-profile-editor min-h-screen p-6">
    <Header user={{ name: form.username || user?.username || "Your profile", avatar: getFileUrl(user?.profilePicture) }} title="Edit your profile" description="Shape how people see you on Notell." showNotification={false} showSettings={false} />
    <main className="max-w-5xl mx-auto mt-8">
      <Stepper steps={steps} currentStep={currentStep} setCurrentStep={setCurrentStep} />
      <section className="mt-8">{renderStep()}</section>
      <Navigation currentStep={currentStep} setCurrentStep={setCurrentStep} totalSteps={steps.length} onSave={handleSave} saving={saving} />
    </main>
    {toast && <StatusToast {...toast} onClose={() => setToast(null)} />}
  </div>;
}
