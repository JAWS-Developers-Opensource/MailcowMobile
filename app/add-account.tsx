import { router } from 'expo-router';
import React from 'react';
import { LoginForm } from '../components/LoginForm';

export default function AddAccountScreen() {
  return <LoginForm onCancel={() => router.back()} onDone={() => router.dismissTo('/')} />;
}
