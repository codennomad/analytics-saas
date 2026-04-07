'use client';

import { useState } from 'react';
import { AppLayout } from '@/components/layout/AppLayout';
import { SettingsLayout } from '@/components/layout/SettingsLayout';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { trpc } from '@/lib/trpc/client';
import { useAuth } from '@/lib/auth/AuthProvider';

export default function ProfileSettingsPage() {
  const { user } = useAuth();
  const utils = trpc.useContext();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const updateProfile = trpc.user.updateProfile.useMutation({
    onSuccess: () => {
      utils.auth.me.invalidate();
      setIsEditingProfile(false);
    },
  });

  const changePassword = trpc.user.changePassword.useMutation({
    onSuccess: () => {
      setIsChangingPassword(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
  });

  const handleEditProfile = () => {
    setName(user?.name || '');
    setEmail(user?.email || '');
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async () => {
    await updateProfile.mutateAsync({
      name: name !== user?.name ? name : undefined,
      email: email !== user?.email ? email : undefined,
    });
  };

  const handleCancelProfile = () => {
    setIsEditingProfile(false);
    setName('');
    setEmail('');
  };

  const handleChangePassword = async () => {
    if (newPassword !== confirmPassword) {
      return;
    }

    await changePassword.mutateAsync({
      currentPassword,
      newPassword,
    });
  };

  const handleCancelPassword = () => {
    setIsChangingPassword(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  return (
    <AppLayout>
      <div className="container mx-auto px-4 py-8">
        <SettingsLayout>
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Profile Information</CardTitle>
                <CardDescription>Update your personal details</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!isEditingProfile ? (
                  <>
                    <div className="space-y-2">
                      <Label>Name</Label>
                      <p className="text-sm">{user?.name}</p>
                    </div>
                    <div className="space-y-2">
                      <Label>Email</Label>
                      <p className="text-sm">{user?.email}</p>
                    </div>
                    <div className="space-y-2">
                      <Label>Role</Label>
                      <p className="text-sm capitalize">{user?.role}</p>
                    </div>
                    <Button onClick={handleEditProfile}>Edit Profile</Button>
                  </>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="name">Name</Label>
                      <Input
                        id="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email">Email</Label>
                      <Input
                        id="email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="your@email.com"
                      />
                    </div>
                    {updateProfile.error && (
                      <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                        {updateProfile.error.message}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <Button onClick={handleSaveProfile} disabled={updateProfile.isPending}>
                        {updateProfile.isPending ? 'Saving...' : 'Save Changes'}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={handleCancelProfile}
                        disabled={updateProfile.isPending}
                      >
                        Cancel
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Change Password</CardTitle>
                <CardDescription>Update your password</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!isChangingPassword ? (
                  <Button onClick={() => setIsChangingPassword(true)}>Change Password</Button>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="currentPassword">Current Password</Label>
                      <Input
                        id="currentPassword"
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="newPassword">New Password</Label>
                      <Input
                        id="newPassword"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="confirmPassword">Confirm New Password</Label>
                      <Input
                        id="confirmPassword"
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />
                      {newPassword && confirmPassword && newPassword !== confirmPassword && (
                        <p className="text-sm text-destructive">Passwords do not match</p>
                      )}
                    </div>
                    {changePassword.error && (
                      <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                        {changePassword.error.message}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <Button
                        onClick={handleChangePassword}
                        disabled={
                          changePassword.isPending ||
                          !currentPassword ||
                          !newPassword ||
                          newPassword !== confirmPassword ||
                          newPassword.length < 8
                        }
                      >
                        {changePassword.isPending ? 'Changing...' : 'Change Password'}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={handleCancelPassword}
                        disabled={changePassword.isPending}
                      >
                        Cancel
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </SettingsLayout>
      </div>
    </AppLayout>
  );
}
