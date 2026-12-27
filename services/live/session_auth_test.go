package main

import (
 "context"
 "errors"
 "os"
 "strconv"
 "testing"
 "time"

 "github.com/golang-jwt/jwt/v5"
)

type fakeSessionValidator struct { valid bool; err error }
func (f fakeSessionValidator) Validate(context.Context,string,string)(bool,error){ return f.valid,f.err }
func (f fakeSessionValidator) Ping(context.Context)error{return f.err}

func TestValidateUserSessionRequiresActiveRedisSession(t *testing.T){
 claims:=jwt.RegisteredClaims{IssuedAt:jwt.NewNumericDate(time.Now().Add(-time.Minute)),ExpiresAt:jwt.NewNumericDate(time.Now().Add(time.Hour))}
 if ok,err:=validateUserSession(context.Background(),fakeSessionValidator{valid:true},"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","42",claims);err!=nil||!ok{t.Fatalf("active session = %v, %v; want true,nil",ok,err)}
 if ok,err:=validateUserSession(context.Background(),fakeSessionValidator{valid:false},"sid-1","42",claims);err!=nil||ok{t.Fatalf("revoked session = %v, %v; want false,nil",ok,err)}
 if ok,err:=validateUserSession(context.Background(),fakeSessionValidator{err:errors.New("redis unavailable")},"sid-1","42",claims);err==nil||ok{t.Fatalf("Redis failure = %v, %v; want false,error",ok,err)}
}

func TestValidateUserSessionBoundsLegacyTokens(t *testing.T){
 cutoff:=time.Now().Add(time.Minute).Unix()
 t.Setenv("SESSION_LEGACY_TOKEN_CUTOFF",strconv.FormatInt(cutoff,10))
 legacy:=jwt.RegisteredClaims{IssuedAt:jwt.NewNumericDate(time.Now().Add(-time.Minute)),ExpiresAt:jwt.NewNumericDate(time.Now().Add(time.Hour))}
 if ok,err:=validateUserSession(context.Background(),nil,"","42",legacy);err!=nil||!ok{t.Fatalf("eligible legacy token = %v, %v; want true,nil",ok,err)}
 tooLong:=jwt.RegisteredClaims{IssuedAt:jwt.NewNumericDate(time.Now().Add(-time.Minute)),ExpiresAt:jwt.NewNumericDate(time.Unix(cutoff,0).Add(73*time.Hour))}
 if ok,_:=validateUserSession(context.Background(),nil,"","42",tooLong);ok{t.Fatal("legacy token expiring beyond grace deadline was accepted")}
 t.Setenv("SESSION_LEGACY_TOKEN_CUTOFF","")
 if ok,_:=validateUserSession(context.Background(),nil,"","42",legacy);ok{t.Fatal("legacy token accepted without a configured cutoff")}
 _=os.Getenv("SESSION_LEGACY_TOKEN_CUTOFF")
}
