import { BRAND } from "@shared/brand";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { registerSchema as insertUserSchema } from "@shared/contracts";
import { useAuth } from "@/hooks/use-auth";
import { Redirect } from "wouter";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2 } from "lucide-react";

export default function AuthPage() {
  const { user, isLoading, error, retry, loginMutation, registerMutation } = useAuth();
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  // Only same-site paths: "/x" but never "//host" or a full URL (open-redirect guard).
  const raw = params.get("next") ?? "";
  const next = raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : null;

  if (isLoading) return <p className="p-8" role="status">Loading your account…</p>;
  if (error) return <div className="space-y-3 p-8"><p role="alert">Unable to load your account.</p><Button onClick={() => void retry()}>Retry</Button></div>;

  // Sign-up starts onboarding (D52); sign-in returns to the page asked for, else the dashboard (D53).
  if (user) return <Redirect to={registerMutation.isSuccess ? "/welcome" : next ?? "/dashboard"} />;

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* Left side - Form */}
      <div className="flex items-center justify-center p-8 bg-background">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-4">
            <h1 className="page-title">{BRAND.name}</h1>
            <p className="club-sub">sign in to your club's practice space</p>
          </div>

          <Tabs defaultValue={params.get("mode") === "register" ? "register" : "login"} className="w-full">
            <TabsList className="grid w-full grid-cols-2 mb-6">
              <TabsTrigger value="login" className="text-base">Login</TabsTrigger>
              <TabsTrigger value="register" className="text-base">Register</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <Card className="shadow-hard-lg">
                <CardHeader>
                  <CardTitle>Welcome back</CardTitle>
                  <CardDescription>
                    Enter your credentials to access your private workspace.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <AuthForm
                    mode="login"
                    onSubmit={(data) => loginMutation.mutate(data)}
                    isLoading={loginMutation.isPending}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="register">
              <Card className="shadow-hard-lg">
                <CardHeader>
                  <CardTitle>Create an account</CardTitle>
                  <CardDescription>
                    Start your competitive programming journey today.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <AuthForm
                    mode="register"
                    onSubmit={(data) => registerMutation.mutate(data)}
                    isLoading={registerMutation.isPending}
                  />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <div className="hidden flex-col justify-center border-l-[3px] border-foreground bg-foreground p-12 text-background lg:flex">
        <div className="max-w-md space-y-8">
          <h2 className="inline-block -rotate-[1.5deg] bg-primary px-4 py-2 text-4xl text-foreground shadow-[6px_6px_0_hsl(var(--background))]">Your club's practice space</h2>
          <ul className="space-y-3 font-mono text-sm leading-6">
            <li>// daily Codeforces problems picked for your rating and weak topics</li>
            <li>// assignments and comments from your club's mentors</li>
            <li>// your journal and training timer stay private</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

function AuthForm({
  mode,
  onSubmit,
  isLoading,
}: {
  mode: "login" | "register";
  onSubmit: (data: any) => void;
  isLoading: boolean;
}) {
  const isRegister = mode === "register";
  const form = useForm<any>({
    resolver: zodResolver(isRegister ? insertUserSchema : loginSchema),
    defaultValues: isRegister ? {
      username: "",
      password: "",
      name: "",
      email: "",
    } : {
      username: "",
      password: "",
    },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {isRegister && (
          <>
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Full Name</FormLabel>
                  <FormControl>
                    <Input placeholder="John Doe" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="john@example.com" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        )}
        <FormField
          control={form.control}
          name="username"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Username</FormLabel>
              <FormControl>
                <Input placeholder="coder123" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Password</FormLabel>
              <FormControl>
                <Input type="password" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {isRegister && <p className="text-xs text-muted-foreground">Use at least 12 characters for your password (maximum 72 UTF-8 bytes).</p>}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {mode === "login" ? "Sign In" : "Create Account"}
        </Button>
      </form>
    </Form>
  );
}

